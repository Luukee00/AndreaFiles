import React, { useState, useRef, useEffect } from 'react';
import { X, Mic, Upload, Sparkles, Square, Play, Pause, RefreshCw, CheckCircle2, FileAudio, AlertCircle } from 'lucide-react';
import { uploadPresigned } from '@vercel/blob/client';
import type { Folder, MediaItem, MediaType } from '../types';
import { startAudioRecording, transcribeAudioFile, isSpeechRecognitionSupported } from '../services/speechRecognition';
import { blobToDataUrl } from '../services/storage';

const MAX_PHOTO_BYTES = 2.8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;

function captureVideoThumbnail(file: File): Promise<Blob> {
  const sourceUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = sourceUrl;

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(sourceUrl);
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Il browser non riesce a creare la copertina del video.'));
    };
    video.addEventListener('error', fail, { once: true });
    video.addEventListener('loadeddata', () => {
      const capture = () => {
        try {
          if (!video.videoWidth || !video.videoHeight) { fail(); return; }
          const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          const context = canvas.getContext('2d');
          if (!context) { fail(); return; }
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(thumbnail => {
            if (settled) return;
            if (!thumbnail) { fail(); return; }
            settled = true;
            cleanup();
            resolve(thumbnail);
          }, 'image/jpeg', 0.8);
        } catch { fail(); }
      };

      if (video.duration > 0.1) {
        video.addEventListener('seeked', capture, { once: true });
        video.currentTime = Math.min(0.1, video.duration / 2);
      } else {
        capture();
      }
    }, { once: true });
  });
}

async function optimizePhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;
  let image: CanvasImageSource & { width: number; height: number };
  if (typeof createImageBitmap === 'function') {
    bitmap = await createImageBitmap(file);
    image = bitmap;
  } else {
    objectUrl = URL.createObjectURL(file);
    const element = new Image();
    element.src = objectUrl;
    try { await element.decode(); }
    catch { URL.revokeObjectURL(objectUrl); throw new Error('Il telefono non riesce a leggere questo formato immagine. Scegli una foto JPEG o PNG.'); }
    image = element;
  }
  try {
    const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Il browser non riesce a elaborare questa immagine.');
    context.imageSmoothingQuality = 'high';

    for (let attempt = 0; attempt < 8; attempt++) {
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const quality = [0.84, 0.78, 0.72, 0.66][attempt % 4];
      let blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
      if (!blob || blob.type !== 'image/webp') {
        context.save();
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.restore();
        blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      }
      if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
      canvas.width = Math.max(1, Math.round(canvas.width * 0.82));
      canvas.height = Math.max(1, Math.round(canvas.height * 0.82));
    }
    throw new Error('La foto è troppo grande per essere ridotta in modo sicuro. Prova a scegliere una foto più piccola.');
  } finally {
    bitmap?.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

interface UploadModalProps {
  isOpen: boolean;
  initialTab?: MediaType;
  folders: Folder[];
  currentFolderId: string;
  onClose: () => void;
  onSaveItem: (item: Omit<MediaItem, 'id' | 'reactions' | 'timestamp'>) => Promise<void>;
}

export const UploadModal: React.FC<UploadModalProps> = ({
  isOpen, initialTab = 'photo', folders, currentFolderId, onClose, onSaveItem
}) => {
  const [activeTab, setActiveTab] = useState<MediaType>(initialTab);

  // Common
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [caption, setCaption] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState(currentFolderId !== 'all' ? currentFolderId : 'generale');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Photo
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Video
  const [videoDataUrl, setVideoDataUrl] = useState<string | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoThumbnailUrl, setVideoThumbnailUrl] = useState<string | undefined>();
  const [isPreparingVideoCover, setIsPreparingVideoCover] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const [videoUploadPhase, setVideoUploadPhase] = useState<'authorizing' | 'uploading' | 'saving' | null>(null);
  const [videoUploadNotice, setVideoUploadNotice] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);

  // Audio
  const [audioSource, setAudioSource] = useState<'record' | 'file'>('record');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioTranscript, setAudioTranscript] = useState('');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcriptionError, setTranscriptionError] = useState<string | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);

  // Refs
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioFileInputRef = useRef<HTMLInputElement>(null);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);
  const activeRecorderRef = useRef<any>(null);
  const timerRef = useRef<any>(null);
  const videoThumbnailRequestRef = useRef(0);

  useEffect(() => { setActiveTab(initialTab); }, [initialTab]);
  useEffect(() => {
    if (currentFolderId !== 'all') setSelectedFolderId(currentFolderId);
  }, [currentFolderId]);
  useEffect(() => {
    if (videoUploadPhase !== 'authorizing') { setVideoUploadNotice(false); return; }
    const timer = setTimeout(() => setVideoUploadNotice(true), 15000);
    return () => clearTimeout(timer);
  }, [videoUploadPhase]);

  if (!isOpen) return null;

  const handlePhotoSelect = async (file: File) => {
    if (!title) setTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' '));
    setPhotoError(null);
    setSubmitError(null);
    setIsPreparingPhoto(true);
    try {
      const optimized = await optimizePhoto(file);
      setPhotoDataUrl(await blobToDataUrl(optimized));
    } catch (cause) {
      setPhotoError(cause instanceof Error ? cause.message : 'Non è stato possibile preparare la foto.');
      setPhotoDataUrl(null);
    } finally { setIsPreparingPhoto(false); }
  };

  const handleStartRecording = async () => {
    setMicError(null);
    setIsRecording(true);
    setRecordingSeconds(0);
    setAudioTranscript('');
    setTranscriptionError(null);

    timerRef.current = setInterval(() => setRecordingSeconds(s => s + 1), 1000);

    try {
      const recorder = await startAudioRecording((text) => setAudioTranscript(text));
      activeRecorderRef.current = recorder;
    } catch (err: any) {
      clearInterval(timerRef.current);
      setIsRecording(false);
      const code = err?.message || '';
      let msg: string;
      if (code === 'PERMISSION_DENIED') {
        msg = 'Permesso microfono negato. Fai clic sull\'icona del lucchetto 🔒 nella barra del browser → abilita il microfono → ricarica la pagina.';
      } else if (code === 'NO_MICROPHONE') {
        msg = 'Nessun microfono trovato. Collega un microfono o usa gli auricolari e riprova.';
      } else if (code === 'MIC_IN_USE') {
        msg = 'Il microfono è in uso da un\'altra applicazione. Chiudila e riprova.';
      } else {
        msg = `Errore microfono: ${code || 'sconosciuto'}. Se il sito non è su HTTPS o localhost, il browser blocca l\'accesso al microfono.`;
      }
      setMicError(msg);
    }
  };

  const handleStopRecording = async () => {
    if (!activeRecorderRef.current) return;
    clearInterval(timerRef.current);
    setIsRecording(false);

    try {
      const { blob, duration, transcript } = await activeRecorderRef.current.stop();
      // ★ Convert to base64 so it survives page reload
      const dataUrl = await blobToDataUrl(blob);
      setAudioDataUrl(dataUrl);
      setAudioDuration(duration);
      if (transcript) setAudioTranscript(transcript);
      if (!title) setTitle(`Messaggio vocale (${duration}s)`);
      setIsTranscribing(true);
      setTranscriptionError(null);
      try {
        const finalTranscript = await transcribeAudioFile(blob);
        setAudioTranscript(finalTranscript);
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : 'Errore sconosciuto';
        setTranscriptionError(`Trascrizione automatica non riuscita: ${detail}${transcript ? ' Puoi correggere la bozza qui sotto.' : ' Puoi inserire il testo manualmente.'}`);
      } finally {
        setIsTranscribing(false);
      }
    } catch (err) {
      console.error('Stop recording error:', err);
      setMicError('Non è stato possibile elaborare la registrazione. Riprova.');
    }
  };

  const handleAudioFileSelect = async (file: File) => {
    if (!title) setTitle(file.name.replace(/\.[^/.]+$/, ''));
    setAudioTranscript('');
    setTranscriptionError(null);
    // ★ Convert to base64 immediately
    const dataUrl = await blobToDataUrl(file);
    setAudioDataUrl(dataUrl);

    setIsTranscribing(true);
    try {
      const transcript = await transcribeAudioFile(file);
      setAudioTranscript(transcript);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : 'Errore sconosciuto';
      setTranscriptionError(`Trascrizione automatica non riuscita: ${detail} Puoi inserire il testo manualmente.`);
    } finally {
      setIsTranscribing(false);
    }
  };

  const resetForm = () => {
    videoThumbnailRequestRef.current += 1;
    if (videoDataUrl?.startsWith('blob:')) URL.revokeObjectURL(videoDataUrl);
    if (videoThumbnailUrl?.startsWith('blob:')) URL.revokeObjectURL(videoThumbnailUrl);
    setTitle(''); setAuthor(''); setCaption('');
    setPhotoDataUrl(null); setPhotoError(null); setSubmitError(null);
    setVideoDataUrl(null); setVideoFile(null); setVideoThumbnailUrl(undefined); setIsPreparingVideoCover(false); setVideoUploadProgress(0); setVideoUploadPhase(null); setVideoError(null);
    setAudioDataUrl(null); setAudioTranscript('');
    setTranscriptionError(null); setIsTranscribing(false);
    setRecordingSeconds(0); setMicError(null);
  };

  const handleVideoSelect = async (file: File) => {
    const requestId = ++videoThumbnailRequestRef.current;
    setVideoError(null);
    if (file.size > MAX_VIDEO_BYTES) {
      if (videoDataUrl?.startsWith('blob:')) URL.revokeObjectURL(videoDataUrl);
      if (videoThumbnailUrl?.startsWith('blob:')) URL.revokeObjectURL(videoThumbnailUrl);
      setVideoFile(null);
      setVideoDataUrl(null);
      setVideoThumbnailUrl(undefined);
      setIsPreparingVideoCover(false);
      setVideoError('Il video supera i 250 MB. Scegli un video più breve o registralo in qualità HD.');
      return;
    }
    if (!title) setTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' '));
    if (videoDataUrl?.startsWith('blob:')) URL.revokeObjectURL(videoDataUrl);
    if (videoThumbnailUrl?.startsWith('blob:')) URL.revokeObjectURL(videoThumbnailUrl);
    setVideoFile(file);
    setVideoUploadProgress(0);
    setVideoDataUrl(URL.createObjectURL(file));
    setVideoThumbnailUrl(undefined);
    setIsPreparingVideoCover(true);
    try {
      const thumbnail = await captureVideoThumbnail(file);
      if (requestId === videoThumbnailRequestRef.current) setVideoThumbnailUrl(URL.createObjectURL(thumbnail));
    } catch (cause) {
      console.warn('Could not generate video cover:', cause);
      if (requestId === videoThumbnailRequestRef.current) setVideoThumbnailUrl(undefined);
    } finally {
      if (requestId === videoThumbnailRequestRef.current) setIsPreparingVideoCover(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !author.trim()) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const tags = ['compleanno', 'andrea'];
      let mediaDataUrl =
        activeTab === 'photo' ? photoDataUrl :
        activeTab === 'audio' ? audioDataUrl :
        undefined;
      let mediaThumbnailUrl: string | undefined;
      if (activeTab === 'video' && videoFile) {
        setVideoUploadProgress(0);
        setVideoUploadPhase('authorizing');
        const statusResponse = await fetch('/api/blob-status');
        if (!statusResponse.ok) throw new Error('Non riesco a verificare lo storage video su Vercel.');
        const blobStatus = await statusResponse.json() as { configured?: boolean };
        if (!blobStatus.configured) throw new Error('Video storage non configurato');
        setVideoUploadPhase('uploading');
        const safeName = videoFile.name.replace(/[^a-zA-Z0-9._-]/g, '-');
        const extension = videoFile.name.split('.').pop()?.toLowerCase() || 'mp4';
        const contentType = videoFile.type.startsWith('video/') ? videoFile.type : ({ mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm', '3gp': 'video/3gpp' }[extension] || 'video/mp4');
        const blob = await uploadPresigned(`videos/${Date.now()}-${safeName || 'memory-video.mp4'}`, videoFile, {
          access: 'public',
          contentType,
          handleUploadUrl: '/api/blob-upload',
          multipart: true,
          onUploadProgress: progress => { setVideoUploadPhase('uploading'); setVideoUploadProgress(progress.percentage); },
        });
        mediaDataUrl = blob.url;
        setVideoUploadPhase('saving');
        if (videoThumbnailUrl) {
          const thumbnail = await fetch(videoThumbnailUrl).then(response => response.blob());
          mediaThumbnailUrl = await blobToDataUrl(thumbnail);
        }
      }
      await onSaveItem({
        type: activeTab,
        title: title.trim(),
        caption: caption.trim() || undefined,
        author: author.trim(),
        folderId: selectedFolderId || 'generale',
        tags,
        dataUrl: mediaDataUrl || undefined,
        thumbnailUrl: mediaThumbnailUrl,
        audioDuration: activeTab === 'audio' ? audioDuration : undefined,
        audioTranscript: activeTab === 'audio' ? audioTranscript : undefined,
        detectedCategory: undefined
      });
      resetForm();
      onClose();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Errore sconosciuto';
      setSubmitError(message.includes('Video storage non configurato')
        ? 'Per caricare video lunghi, collega prima un Blob Store al progetto Vercel (Storage → Create → Blob).'
        : message.includes('storage video su Vercel')
          ? `${message} Controlla che l’API del progetto sia raggiungibile.`
        : message.includes('413') || message.includes('FUNCTION_PAYLOAD_TOO_LARGE')
          ? 'Il file supera il limite di caricamento previsto.'
          : `Il ricordo non è stato caricato. ${message}`);
    } finally {
      setIsSubmitting(false);
      setVideoUploadPhase(null);
    }
  };

  const tabs: { key: MediaType; label: string; emoji: string }[] = [
    { key: 'photo', label: 'Foto', emoji: '📷' },
    { key: 'video', label: 'Video', emoji: '🎬' },
    { key: 'audio', label: 'Vocale', emoji: '🎙️' },
    { key: 'text',  label: 'Dedica', emoji: '💌' }
  ];

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-content" style={{ width: '100%', maxWidth: 520 }}>
        {/* Header */}
        <div style={{
          padding: '18px 20px 14px',
          borderBottom: '1px solid var(--border)',
          display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
          position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 1
        }}>
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 700, color: 'var(--text)', margin: 0 }}>
              Aggiungi un ricordo
            </h2>
            <p style={{ fontSize: 13, color: 'var(--text-3)', margin: '2px 0 0' }}>
              per i 18 anni di Andrea 🎂
            </p>
          </div>
          <button className="btn-icon" onClick={onClose}><X size={18} /></button>
        </div>

        {/* Tab switcher */}
        <div style={{
          display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
          gap: 4, padding: '12px 16px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface-2)'
        }}>
          {tabs.map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              style={{
                padding: '8px 4px',
                borderRadius: 8, border: 'none',
                background: activeTab === tab.key ? 'var(--surface)' : 'transparent',
                boxShadow: activeTab === tab.key ? 'var(--shadow-sm)' : 'none',
                cursor: 'pointer',
                fontSize: 13, fontWeight: 700,
                color: activeTab === tab.key ? 'var(--text)' : 'var(--text-3)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
                transition: 'all 0.15s ease'
              }}
            >
              <span style={{ fontSize: 18 }}>{tab.emoji}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>

            {/* ── PHOTO TAB ── */}
            {activeTab === 'photo' && (
              <div>
                <input ref={fileInputRef} type="file" accept="image/*" className="hidden" style={{ display: 'none' }}
                      onChange={e => { const f = e.target.files?.[0]; if (f) void handlePhotoSelect(f); }} />

                {!photoDataUrl ? (
                  <div
                    className="dropzone"
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void handlePhotoSelect(f); }}
                  >
                    {isPreparingPhoto ? <><RefreshCw size={24} className="animate-spin" color="var(--gold)" /><p style={{ fontWeight: 700, color: 'var(--text)' }}>Ottimizzo la foto per il caricamento…</p></> : <><Upload size={28} color="var(--text-3)" style={{ marginBottom: 10 }} /><p style={{ fontWeight: 700, color: 'var(--text)', margin: '0 0 4px' }}>Trascina la foto qui</p><p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>oppure <span style={{ color: 'var(--gold)', textDecoration: 'underline', cursor: 'pointer' }}>sfoglia i file</span></p></>}
                  </div>
                ) : (
                  <div style={{ borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)', position: 'relative' }}>
                    <img src={photoDataUrl} alt="Preview" style={{ width: '100%', maxHeight: 260, objectFit: 'contain', display: 'block', background: '#f0ece5' }} />
                    <button
                      type="button"
                      onClick={() => { setPhotoDataUrl(null); setPhotoError(null); }}
                      style={{ position: 'absolute', top: 8, right: 8, width: 28, height: 28, borderRadius: 6, background: 'rgba(0,0,0,0.55)', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    ><X size={14} /></button>

                  </div>
                )}
                {photoError && <p role="alert" style={{ margin: '8px 0 0', color: '#9f302a', fontSize: 12 }}>{photoError}</p>}
              </div>
            )}

            {/* ── VIDEO TAB ── */}
            {activeTab === 'video' && (
              <div>
                {!videoDataUrl ? (
                  <label style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    gap: 10, padding: '36px 20px',
                    border: '2px dashed var(--border-2)', borderRadius: 12,
                    background: 'var(--surface-2)', cursor: 'pointer', textAlign: 'center',
                  }}>
                    <Upload size={28} color="var(--gold)" />
                    <div>
                      <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>Scegli un video ricordo</p>
                      <p style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>MP4, MOV, WebM · massimo 250 MB (circa 1 minuto in HD)</p>
                    </div>
                    <input
                      type="file"
                      accept="video/*"
                      style={{ display: 'none' }}
                      onChange={e => e.target.files?.[0] && handleVideoSelect(e.target.files[0])}
                    />
                  </label>
                ) : (
                  <div style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border)', background: '#0f172a' }}>
                    <div style={{ position: 'relative' }}>
                      <video src={videoDataUrl} poster={videoThumbnailUrl} controls playsInline style={{ width: '100%', maxHeight: 240, display: 'block' }} />
                      <button
                        type="button"
                        onClick={() => {
                          videoThumbnailRequestRef.current += 1;
                          if (videoDataUrl?.startsWith('blob:')) URL.revokeObjectURL(videoDataUrl);
                          if (videoThumbnailUrl?.startsWith('blob:')) URL.revokeObjectURL(videoThumbnailUrl);
                          setVideoDataUrl(null); setVideoFile(null); setVideoThumbnailUrl(undefined); setIsPreparingVideoCover(false); setVideoUploadProgress(0);
                        }}
                        style={{
                          position: 'absolute', top: 8, right: 8,
                          background: 'rgba(0,0,0,0.65)', color: '#fff',
                          border: 'none', borderRadius: 99, width: 28, height: 28,
                          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                        }}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                )}
                {videoError && (
                  <p style={{ fontSize: 12, color: '#ef4444', marginTop: 8 }}>{videoError}</p>
                )}
              </div>
            )}

            {/* ── AUDIO TAB ── */}
            {activeTab === 'audio' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Toggle record vs file */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  {(['record', 'file'] as const).map(src => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => { setAudioSource(src); setAudioDataUrl(null); setAudioTranscript(''); setMicError(null); }}
                      style={{
                        padding: '9px 8px', borderRadius: 8, border: '1px solid var(--border)',
                        background: audioSource === src ? 'var(--text)' : 'var(--surface)',
                        color: audioSource === src ? '#fff' : 'var(--text-2)',
                        fontWeight: 600, fontSize: 13, cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {src === 'record' ? '🎙️ Registra' : '📁 Carica file'}
                    </button>
                  ))}
                </div>

                {/* Mic error banner */}
                {micError && (
                  <div style={{
                    padding: '12px 14px', borderRadius: 10,
                    background: '#fef2f2', border: '1px solid #fca5a5',
                    display: 'flex', gap: 8, alignItems: 'flex-start'
                  }}>
                    <AlertCircle size={16} color="#ef4444" style={{ flexShrink: 0, marginTop: 1 }} />
                    <p style={{ fontSize: 12, color: '#991b1b', margin: 0, lineHeight: 1.5 }}>{micError}</p>
                  </div>
                )}

                {/* RECORD */}
                {audioSource === 'record' && (
                  <div style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16,
                    padding: '24px 20px', borderRadius: 12, background: 'var(--surface-2)',
                    border: '1px solid var(--border)', textAlign: 'center'
                  }}>
                    {!audioDataUrl ? (
                      <>
                        <button
                          type="button"
                          onClick={isRecording ? handleStopRecording : handleStartRecording}
                          className={isRecording ? 'recording-pulse' : ''}
                          style={{
                            width: 72, height: 72, borderRadius: '50%',
                            background: isRecording ? '#ef4444' : 'var(--gold)',
                            color: '#fff', border: 'none', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            transition: 'transform 0.15s ease', boxShadow: isRecording
                              ? '0 4px 20px rgba(239,68,68,0.3)'
                              : '0 4px 20px rgba(184,147,90,0.3)'
                          }}
                        >
                          {isRecording ? <Square size={24} fill="white" /> : <Mic size={28} />}
                        </button>
                        <div>
                          <p style={{ fontWeight: 700, margin: '0 0 4px', fontSize: 14, color: 'var(--text)' }}>
                            {isRecording ? `Registrazione in corso — ${recordingSeconds}s` : 'Clicca per registrare'}
                          </p>
                          <p style={{ fontSize: 12, color: 'var(--text-3)', margin: 0 }}>
                            {isRecording
                              ? isSpeechRecognitionSupported() ? 'Anteprima dal browser; Whisper rifinisce la trascrizione al termine' : 'Whisper trascriverà l’audio al termine della registrazione'
                              : 'Fai gli auguri ad Andrea o racconta un ricordo'}
                          </p>
                        </div>
                        {audioTranscript && isRecording && (
                          <div style={{ width: '100%', padding: '10px 14px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                            <p style={{ fontSize: 12, color: 'var(--text-2)', margin: 0, fontStyle: 'italic', textAlign: 'left' }}>
                              "{audioTranscript}"
                            </p>
                          </div>
                        )}
                      </>
                    ) : (
                      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 10, background: 'var(--surface)', border: '1px solid var(--gold-light)' }}>
                          <button
                            type="button"
                            onClick={() => {
                              if (!audioPreviewRef.current) return;
                              if (isPlayingPreview) { audioPreviewRef.current.pause(); setIsPlayingPreview(false); }
                              else { audioPreviewRef.current.play(); setIsPlayingPreview(true); }
                            }}
                            style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--gold)', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                          >
                            {isPlayingPreview ? <Pause size={16} fill="white" /> : <Play size={16} fill="white" style={{ marginLeft: 2 }} />}
                          </button>
                          <div style={{ textAlign: 'left', flex: 1 }}>
                            <p style={{ fontSize: 12, fontWeight: 700, margin: 0, color: 'var(--text)' }}>
                              Audio registrato ({audioDuration}s)
                            </p>
                            <p style={{ fontSize: 11, color: 'var(--text-3)', margin: 0, display: 'flex', alignItems: 'center', gap: 4 }}>
                              <CheckCircle2 size={11} color="green" /> Pronto
                            </p>
                          </div>
                          <button type="button" onClick={() => { setAudioDataUrl(null); setAudioTranscript(''); }} style={{ fontSize: 12, color: 'var(--text-3)', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
                            Riregistra
                          </button>
                        </div>
                        <audio ref={audioPreviewRef} src={audioDataUrl!} onEnded={() => setIsPlayingPreview(false)} />
                      </div>
                    )}
                  </div>
                )}

                {/* FILE UPLOAD */}
                {audioSource === 'file' && (
                  <div>
                    <input ref={audioFileInputRef} type="file" accept="audio/*" style={{ display: 'none' }}
                      onChange={e => { const f = e.target.files?.[0]; if (f) handleAudioFileSelect(f); }} />
                    {!audioDataUrl ? (
                      <div className="dropzone" onClick={() => audioFileInputRef.current?.click()}>
                        <FileAudio size={28} color="var(--text-3)" style={{ marginBottom: 10 }} />
                        <p style={{ fontWeight: 700, color: 'var(--text)', margin: '0 0 4px' }}>Seleziona file audio</p>
                        <p style={{ fontSize: 12, color: 'var(--text-3)', margin: 0 }}>.mp3, .wav, .m4a, .ogg</p>
                      </div>
                    ) : (
                      <div style={{ padding: '10px 14px', borderRadius: 10, background: 'var(--surface-2)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8 }}>
                        <FileAudio size={20} color="var(--gold)" />
                        <p style={{ fontSize: 13, fontWeight: 600, margin: 0, flex: 1, color: 'var(--text)' }}>File caricato ✓</p>
                        {isTranscribing && <span style={{ fontSize: 12, color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 4 }}><RefreshCw size={12} className="animate-spin" /> Trascrizione...</span>}
                        <button type="button" onClick={() => { setAudioDataUrl(null); setAudioTranscript(''); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)' }}><X size={14} /></button>
                      </div>
                    )}
                  </div>
                )}

                {/* Transcript editable */}
                <div>
                  <label className="label">
                    Trascrizione audio
                    {isTranscribing && <span style={{ fontWeight: 400, color: 'var(--text-3)', marginLeft: 6 }}>— {audioTranscript ? 'miglioramento con Whisper in corso…' : 'trascrizione in corso… (al primo utilizzo il modello deve essere scaricato)'}</span>}
                  </label>
                  <textarea
                    className="input textarea"
                    rows={3}
                    placeholder="La trascrizione dell'audio apparirà qui. Puoi modificarla..."
                    value={audioTranscript}
                    onChange={e => setAudioTranscript(e.target.value)}
                  />
                  {transcriptionError && <p role="alert" style={{ margin: '7px 0 0', padding: '9px 11px', borderRadius: 8, color: '#9f302a', background: '#fff1f0', border: '1px solid #f3c5c1', fontSize: 12 }}>{transcriptionError}</p>}
                </div>
              </div>
            )}

            {/* ── TEXT TAB ── */}
            {activeTab === 'text' && (
              <div>
                <label className="label">La tua dedica *</label>
                <textarea
                  className="input textarea font-handwriting"
                  required={activeTab === 'text'}
                  rows={5}
                  placeholder="Caro Andrea, per i tuoi 18 anni volevo dirti..."
                  value={caption}
                  onChange={e => setCaption(e.target.value)}
                  style={{ fontSize: 18, lineHeight: 1.5 }}
                />
              </div>
            )}

            {/* COMMON FIELDS */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label className="label">Titolo *</label>
                <input className="input" type="text" required placeholder="Es. Estate a Gallipoli" value={title} onChange={e => setTitle(e.target.value)} />
              </div>
              <div>
                <label className="label">Il tuo nome *</label>
                <input className="input" type="text" required placeholder="Es. Marco" value={author} onChange={e => setAuthor(e.target.value)} />
              </div>
            </div>

            {activeTab !== 'text' && (
              <div>
                <label className="label">Descrizione (opzionale)</label>
                <input className="input" type="text" placeholder="Aggiungi una nota o un aneddoto..." value={caption} onChange={e => setCaption(e.target.value)} />
              </div>
            )}

            <div>
              <label className="label">Cartella</label>
              <select className="input select" value={selectedFolderId} onChange={e => setSelectedFolderId(e.target.value)}>
                {folders.map(f => <option key={f.id} value={f.id}>{f.icon} {f.name}</option>)}
              </select>
            </div>

            {submitError && <p role="alert" style={{ margin: 0, padding: '10px 12px', borderRadius: 9, color: '#9f302a', background: '#fff1f0', border: '1px solid #f3c5c1', fontSize: 12 }}>{submitError}</p>}

            {/* Submit */}
            <button
              type="submit"
              disabled={isSubmitting || isPreparingPhoto || isPreparingVideoCover || isTranscribing || (activeTab === 'photo' && !photoDataUrl) || (activeTab === 'video' && !videoDataUrl) || (activeTab === 'audio' && !audioDataUrl)}
              className="btn btn-gold"
              style={{ width: '100%', padding: '13px 20px', fontSize: 14, borderRadius: 10 }}
            >
                {isSubmitting
                ? <><RefreshCw size={16} className="animate-spin" /> {videoUploadPhase === 'authorizing' ? 'Connessione allo storage video…' : videoUploadPhase === 'uploading' ? `Caricamento video… ${videoUploadProgress}%` : videoUploadPhase === 'saving' ? 'Salvataggio ricordo…' : 'Salvataggio...'}</>
                : isPreparingVideoCover ? <><RefreshCw size={16} className="animate-spin" /> Creo la copertina…</> : <><Sparkles size={16} /> Pubblica Ricordo</>
              }
            </button>
            {videoUploadNotice && <p role="status" style={{ margin: '-5px 0 0', color: 'var(--text-2)', fontSize: 12 }}>L’autorizzazione allo storage sta impiegando più del previsto. Se resta così, verifica che il Blob Store sia collegato all’ambiente Production.</p>}
          </div>
        </form>
      </div>
    </div>
  );
};
