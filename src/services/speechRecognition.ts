// Speech Recognition & Audio Tools (100% Free & Browser-native)

// Extended window type for webkitSpeechRecognition
declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

export interface LiveVoiceRecorder {
  start: () => Promise<void>;
  stop: () => Promise<{ audioBlob: Blob; duration: number; transcript: string; audioUrl: string }>;
  isRecording: boolean;
  getTranscript: () => string;
}

/**
 * Checks if browser supports SpeechRecognition
 */
export function isSpeechRecognitionSupported(): boolean {
  return typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
}

/**
 * Creates a live speech-to-text listener
 */
export function createSpeechRecognizer(
  onTranscriptChange: (text: string, isFinal: boolean) => void,
  onError?: (err: any) => void
) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  
  if (!SpeechRecognition) {
    console.warn('Speech Recognition not supported in this browser.');
    return null;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = 'it-IT';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let currentTranscript = '';
  let lastInterim = '';
  let shouldBeListening = false;

  recognition.onresult = (event: any) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) {
        currentTranscript += result[0].transcript + ' ';
        lastInterim = '';
        onTranscriptChange(currentTranscript.trim(), true);
      } else {
        interim += result[0].transcript;
      }
    }
    if (interim) {
      lastInterim = interim;
      onTranscriptChange((currentTranscript + ' ' + interim).trim(), false);
    }
  };

  recognition.onend = () => {
    if (lastInterim) {
      currentTranscript += lastInterim + ' ';
      lastInterim = '';
      onTranscriptChange(currentTranscript.trim(), true);
    }
    if (shouldBeListening) {
      try {
        recognition.start();
      } catch {
        // Ignore if already started
      }
    }
  };

  recognition.onerror = (event: any) => {
    // 'no-speech' and 'audio-capture' are non-fatal; ignore them silently
    if (event.error === 'no-speech' || event.error === 'audio-capture' || event.error === 'aborted') return;
    console.warn('Speech recognition error:', event.error);
    if (onError) onError(event);
  };

  return {
    start: () => {
      currentTranscript = '';
      lastInterim = '';
      shouldBeListening = true;
      try {
        recognition.start();
      } catch (e) {
        console.warn('Recognition already started or error:', e);
      }
    },
    stop: () => {
      shouldBeListening = false;
      try {
        recognition.stop();
      } catch (e) {
        console.warn('Error stopping recognition:', e);
      }
      return (currentTranscript + ' ' + lastInterim).trim();
    },
    getFinalTranscript: () => (currentTranscript + ' ' + lastInterim).trim()
  };
}

/**
 * Records audio from the microphone with optional live transcription.
 * NOTE: does NOT call getUserMedia twice — permission is requested once here.
 */
export async function startAudioRecording(
  onTranscriptUpdate?: (text: string) => void
): Promise<{
  stop: () => Promise<{ blob: Blob; url: string; duration: number; transcript: string }>;
  mediaRecorder: MediaRecorder;
}> {
  // Single getUserMedia call — no pre-flight needed
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err: any) {
    // Re-throw with a clear, localised message
    if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
      throw new Error('PERMISSION_DENIED');
    } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
      throw new Error('NO_MICROPHONE');
    } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
      throw new Error('MIC_IN_USE');
    } else {
      throw new Error(`MIC_ERROR:${err?.message || err?.name || 'unknown'}`);
    }
  }

  // Pick a supported MIME type
  const mimeType = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
    'audio/mp4',
  ].find(t => MediaRecorder.isTypeSupported(t)) || '';

  const mediaRecorder = mimeType
    ? new MediaRecorder(stream, { mimeType })
    : new MediaRecorder(stream);

  const audioChunks: Blob[] = [];
  const startTime = Date.now();
  let transcript = '';

  // Start speech recognition alongside recording
  const speech = createSpeechRecognizer((text) => {
    transcript = text;
    if (onTranscriptUpdate) onTranscriptUpdate(text);
  });

  if (speech) {
    speech.start();
  }

  mediaRecorder.ondataavailable = (event) => {
    if (event.data.size > 0) {
      audioChunks.push(event.data);
    }
  };

  // Request data every 250ms to avoid empty chunk on short recordings
  mediaRecorder.start(250);

  return {
    mediaRecorder,
    stop: () => {
      return new Promise((resolve) => {
        mediaRecorder.onstop = () => {
          const duration = Math.max(1, Math.round((Date.now() - startTime) / 1000));
          const finalMime = mediaRecorder.mimeType || 'audio/webm';
          const blob = new Blob(audioChunks, { type: finalMime });
          const url = URL.createObjectURL(blob);

          if (speech) {
            const finalT = speech.stop();
            if (finalT) transcript = finalT;
          }

          // Release microphone
          stream.getTracks().forEach(track => track.stop());

          if (!transcript.trim()) {
            transcript = 'Messaggio vocale registrato 🎙️';
          }

          resolve({ blob, url, duration, transcript: transcript.trim() });
        };

        mediaRecorder.stop();
      });
    }
  };
}

let whisperPipelinePromise: Promise<any> | null = null;

async function getWhisperPipeline() {
  if (!whisperPipelinePromise) {
    whisperPipelinePromise = (async () => {
      const { pipeline } = await import('@huggingface/transformers');
      return pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny');
    })();
  }
  return whisperPipelinePromise;
}

async function decodeAudioTo16kMono(file: File): Promise<Float32Array> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const audioCtx = new AudioCtx({ sampleRate: 16000 });
  try {
    const decoded = await audioCtx.decodeAudioData(arrayBuffer);
    if (decoded.sampleRate === 16000 && decoded.numberOfChannels === 1) {
      return decoded.getChannelData(0);
    }
    const offlineCtx = new OfflineAudioContext(
      1,
      Math.ceil(decoded.duration * 16000),
      16000
    );
    const source = offlineCtx.createBufferSource();
    source.buffer = decoded;
    source.connect(offlineCtx.destination);
    source.start(0);
    const rendered = await offlineCtx.startRendering();
    return rendered.getChannelData(0);
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

/**
 * Transcribes an uploaded audio file in-browser using Whisper (Xenova/whisper-tiny).
 */
export async function transcribeAudioFile(file: File): Promise<string> {
  try {
    const [audioData, transcriber] = await Promise.all([
      decodeAudioTo16kMono(file),
      getWhisperPipeline(),
    ]);
    const result = await transcriber(audioData, {
      language: 'italian',
      task: 'transcribe',
    });
    const text = (Array.isArray(result) ? result[0]?.text : result?.text) || '';
    if (text.trim()) {
      return text.trim();
    }
  } catch (err) {
    console.warn('Whisper transcription fallback:', err);
  }
  const name = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
  return `Messaggio audio: "${name}"`;
}
