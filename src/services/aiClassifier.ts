import type { Folder } from '../types';

export interface ClassificationResult {
  suggestedFolderId: string;
  folderName: string;
  confidence: number;
  tags: string[];
  explanation: string;
}

interface ImageHistogramStats {
  blueRatio: number;     // Sea / sky
  greenRatio: number;    // Mountains / forest / pitch
  darkRatio: number;     // Night / party
  neonWarmRatio: number; // Party lights / warm indoor
  sepiaRatio: number;    // Vintage / childhood
  brightRatio: number;   // Snow / bright indoor
}

interface CategoryRule {
  folderId: string;
  folderName: string;
  keywords: string[];
  visualCheck?: (stats: ImageHistogramStats) => number;
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    folderId: 'mare',
    folderName: 'Mare & Spiaggia 🏖️',
    keywords: [
      'mare', 'sea', 'beach', 'spiaggia', 'costa', 'estate', 'summer', 'sole',
      'ombrellone', 'sabbia', 'acqua', 'barca', 'puglia', 'sardegna', 'sicilia',
      'grecia', 'onde', 'tuffo', 'tuffi', 'piscina', 'bagno', 'tramonto', 'gallipoli',
      'rimini', 'riccione', 'salento', 'ibiza', 'croazia', 'lido'
    ],
    visualCheck: (s) => {
      if (s.blueRatio > 0.28) return Math.min(1, s.blueRatio * 1.4);
      return 0;
    }
  },
  {
    folderId: 'montagna',
    folderName: 'Montagna & Trekking 🏔️',
    keywords: [
      'montagna', 'mountain', 'trekking', 'alpi', 'dolomiti', 'neve', 'snow',
      'sci', 'sciare', 'snowboard', 'bosco', 'sentiero', 'vetta', 'rifugio',
      'natura', 'escursione', 'baita', 'cima', 'lago', 'camminata', 'trentino', 'valle'
    ],
    visualCheck: (s) => {
      if (s.greenRatio > 0.3 && s.blueRatio > 0.1) return 0.75;
      if (s.brightRatio > 0.45) return 0.6; // Snowy peaks
      if (s.greenRatio > 0.35) return 0.55;
      return 0;
    }
  },
  {
    folderId: 'feste',
    folderName: 'Feste & Serate 🍾',
    keywords: [
      'festa', 'party', '18', 'compleanno', 'birthday', 'torta', 'disco', 'discoteca',
      'serata', 'cocktail', 'brindisi', 'locale', 'musica', 'ballo', 'notte',
      'festeggiamenti', 'capodanno', 'sabato', 'drink', 'birra', 'spritz', 'prosecco',
      'auguri', 'candeline', 'club', 'dj', 'pub'
    ],
    visualCheck: (s) => {
      if (s.darkRatio > 0.35 && s.neonWarmRatio > 0.15) return 0.85;
      if (s.darkRatio > 0.45) return 0.55;
      return 0;
    }
  },
  {
    folderId: 'scuola',
    folderName: 'Scuola & Cazzeggio 📚',
    keywords: [
      'scuola', 'school', 'classe', 'liceo', 'medie', 'banco', 'banchi', 'intervallo',
      'prof', 'gita', 'compiti', 'interrogazione', 'aula', 'studio', 'maturita',
      'universita', 'esame', 'lezioni', 'ricreazione', 'compagni', 'zaino'
    ],
    visualCheck: (s) => {
      if (s.brightRatio > 0.3 && s.darkRatio < 0.2 && s.blueRatio < 0.15) return 0.25;
      return 0;
    }
  },
  {
    folderId: 'sport',
    folderName: 'Sport & Calcetto ⚽',
    keywords: [
      'sport', 'calcio', 'calcetto', 'partita', 'campo', 'palestra', 'gym', 'basket',
      'corsa', 'tennis', 'padel', 'stadio', 'allenamento', 'vittoria', 'torneo',
      'gol', 'goal', 'doppietta', 'squadra', 'nuoto', 'bici', 'ciclismo'
    ],
    visualCheck: (s) => {
      if (s.greenRatio > 0.42 && s.blueRatio < 0.15) return 0.7;
      return 0;
    }
  },
  {
    folderId: 'infanzia',
    folderName: 'Ricordi di Infanzia 👶',
    keywords: [
      'bambino', 'piccolo', 'piccoli', 'infanzia', 'baby', 'asilo', 'elementari',
      'primi anni', 'vintage', 'vecchia', 'anni fa', 'ricordo', 'figurine', 'giocattoli',
      'parco', 'bici', 'nonni', 'famiglia'
    ],
    visualCheck: (s) => {
      if (s.sepiaRatio > 0.35) return 0.65;
      return 0;
    }
  }
];

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rNorm = r / 255;
  const gNorm = g / 255;
  const bNorm = b / 255;
  const max = Math.max(rNorm, gNorm, bNorm);
  const min = Math.min(rNorm, gNorm, bNorm);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rNorm: h = (gNorm - bNorm) / d + (gNorm < bNorm ? 6 : 0); break;
      case gNorm: h = (bNorm - rNorm) / d + 2; break;
      case bNorm: h = (rNorm - gNorm) / d + 4; break;
    }
    h *= 60;
  }

  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

/**
 * Analyzes an image by sampling a 64x64 grid and computing color-bucket ratios
 */
async function analyzeImagePixels(imageSrc: string): Promise<ImageHistogramStats> {
  return new Promise((resolve) => {
    const fallback: ImageHistogramStats = {
      blueRatio: 0,
      greenRatio: 0,
      darkRatio: 0,
      neonWarmRatio: 0,
      sepiaRatio: 0,
      brightRatio: 0,
    };

    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = 64;
        canvas.height = 64;

        if (!ctx) {
          resolve(fallback);
          return;
        }

        ctx.drawImage(img, 0, 0, 64, 64);
        const data = ctx.getImageData(0, 0, 64, 64).data;
        const total = data.length / 4;

        let blue = 0;
        let green = 0;
        let dark = 0;
        let neonWarm = 0;
        let sepia = 0;
        let bright = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const { h, s, l } = rgbToHsl(r, g, b);

          if (l < 22) dark++;
          if (l > 82 && s < 25) bright++;
          if (h >= 180 && h <= 245 && s > 28 && l > 20) blue++;
          if (h >= 75 && h <= 165 && s > 22 && l > 15 && l < 80) green++;
          if ((h <= 35 || h >= 295) && s > 48 && l > 25 && l < 80) neonWarm++;
          if (h >= 22 && h <= 50 && s >= 15 && s <= 50 && l >= 30 && l <= 75) sepia++;
        }

        resolve({
          blueRatio: blue / total,
          greenRatio: green / total,
          darkRatio: dark / total,
          neonWarmRatio: neonWarm / total,
          sepiaRatio: sepia / total,
          brightRatio: bright / total,
        });
      } catch {
        resolve(fallback);
      }
    };

    img.onerror = () => resolve(fallback);
    img.src = imageSrc;
  });
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Classifies text (title, caption, transcript, filename) into the best matching folder
 */
export function classifyText(
  text: string,
  folders: Folder[] = []
): ClassificationResult {
  const normalized = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const tokens = new Set(tokenize(text));

  const scores: { folderId: string; folderName: string; score: number; tags: string[]; matchedWhy: string }[] = [];

  for (const cat of CATEGORY_RULES) {
    let score = 0;
    const matchedTags: string[] = [];

    for (const kw of cat.keywords) {
      if (tokens.has(kw) || (kw.length > 4 && normalized.includes(kw))) {
        score += 0.55;
        matchedTags.push(kw);
      }
    }

    if (score > 0) {
      scores.push({
        folderId: cat.folderId,
        folderName: cat.folderName,
        score,
        tags: matchedTags.slice(0, 4),
        matchedWhy: `Parole chiave rilevate: ${matchedTags.slice(0, 3).join(', ')}`,
      });
    }
  }

  // Also check custom user-created folders
  for (const folder of folders) {
    if (folder.isDefault) continue;
    const folderTokens = tokenize(`${folder.name} ${folder.description || ''}`);
    const matched = folderTokens.filter((t) => t.length > 2 && tokens.has(t));
    if (matched.length > 0) {
      scores.push({
        folderId: folder.id,
        folderName: `${folder.name} ${folder.icon}`,
        score: matched.length * 0.65,
        tags: matched.slice(0, 4),
        matchedWhy: `Corrispondenza con cartella "${folder.name}"`,
      });
    }
  }

  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];

  if (!best || best.score < 0.4) {
    return {
      suggestedFolderId: 'generale',
      folderName: 'Momenti & Dediche ✨',
      confidence: 0.6,
      tags: ['ricordo', 'compleanno', 'amici'],
      explanation: 'Nessun tema specifico rilevato: salvato in Momenti & Dediche',
    };
  }

  return {
    suggestedFolderId: best.folderId,
    folderName: best.folderName,
    confidence: Math.min(0.98, Math.max(0.68, Number((0.6 + best.score * 0.2).toFixed(2)))),
    tags: best.tags,
    explanation: best.matchedWhy,
  };
}

/**
 * Classifies an image based on metadata/caption keywords + visual histogram analysis
 */
export async function classifyImage(
  imageSrc: string,
  filename: string = '',
  caption: string = '',
  folders: Folder[] = []
): Promise<ClassificationResult> {
  const combinedText = `${filename} ${caption}`;
  const textResult = classifyText(combinedText, folders);

  // If text/caption already gave a strong match, trust it
  if (textResult.suggestedFolderId !== 'generale' && textResult.confidence >= 0.72) {
    return textResult;
  }

  const stats = await analyzeImagePixels(imageSrc);
  const visualScores: { folderId: string; folderName: string; score: number }[] = [];

  for (const cat of CATEGORY_RULES) {
    if (!cat.visualCheck) continue;
    const vScore = cat.visualCheck(stats);
    if (vScore > 0.35) {
      visualScores.push({
        folderId: cat.folderId,
        folderName: cat.folderName,
        score: vScore,
      });
    }
  }

  visualScores.sort((a, b) => b.score - a.score);
  const bestVisual = visualScores[0];

  if (!bestVisual) {
    return textResult;
  }

  return {
    suggestedFolderId: bestVisual.folderId,
    folderName: bestVisual.folderName,
    confidence: Math.min(0.9, Math.max(0.62, Number(bestVisual.score.toFixed(2)))),
    tags: [bestVisual.folderId, 'foto'],
    explanation: `Riconoscimento visivo: atmosfera ${bestVisual.folderName}`,
  };
}
