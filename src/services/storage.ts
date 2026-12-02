import Dexie, { type Table } from 'dexie';
import type { Folder, MediaItem, ReactionCounts } from '../types';

const API_BASE = (import.meta as any).env?.VITE_API_URL || '';

export class AndreaDatabase extends Dexie {
  items!: Table<MediaItem, string>;
  folders!: Table<Folder, string>;

  constructor() {
    super('AndreasFilesDB_v2');
    this.version(1).stores({
      items: 'id, type, folderId, author, timestamp',
      folders: 'id, name, createdAt'
    });
  }
}

export const db = new AndreaDatabase();

export const DEFAULT_FOLDERS: Folder[] = [
  { id: 'mare',      name: 'Mare & Spiaggia',      icon: '🏖️', description: 'Vacanze estive, tuffi e serate sulla spiaggia', color: '#0ea5e9', bgGradient: 'from-cyan-500/20 to-blue-600/20', isDefault: true, createdAt: 1 },
  { id: 'montagna',  name: 'Montagna & Trekking',   icon: '🏔️', description: 'Vette, sci e rifugi', color: '#10b981', bgGradient: 'from-emerald-500/20 to-teal-700/20', isDefault: true, createdAt: 2 },
  { id: 'feste',     name: 'Feste & Serate',        icon: '🍾', description: 'Serate leggendarie e brindisi', color: '#f59e0b', bgGradient: 'from-amber-500/20 to-orange-600/20', isDefault: true, createdAt: 3 },
  { id: 'scuola',    name: 'Scuola & Cazzeggio',    icon: '📚', description: 'Anni tra i banchi e risate', color: '#8b5cf6', bgGradient: 'from-purple-500/20 to-indigo-600/20', isDefault: true, createdAt: 4 },
  { id: 'sport',     name: 'Sport & Calcetto',      icon: '⚽', description: 'Tornei e gol storici', color: '#ef4444', bgGradient: 'from-rose-500/20 to-red-600/20', isDefault: true, createdAt: 5 },
  { id: 'infanzia',  name: 'Ricordi di Infanzia',   icon: '👶', description: 'I primi anni assieme', color: '#ec4899', bgGradient: 'from-pink-500/20 to-rose-400/20', isDefault: true, createdAt: 6 },
  { id: 'generale',  name: 'Momenti & Dediche',     icon: '✨', description: 'Pensieri liberi e foto spontanee', color: '#eab308', bgGradient: 'from-yellow-500/20 to-amber-600/20', isDefault: true, createdAt: 7 }
];

/* ────────────── HELPERS ────────────── */

/** Convert a Blob to a base64 data URL (survives page reload & DB storage) */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`API ${res.status}: ${text || res.statusText}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/* ────────────── INIT (local fallback) ────────────── */

let initPromise: Promise<void> | null = null;

function initializeLocalFallback(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const folderCount = await db.folders.count();
      if (folderCount === 0) {
        await db.folders.bulkPut(DEFAULT_FOLDERS);
      }
    })();
  }
  return initPromise;
}

/* ────────────── PUBLIC API ────────────── */

export async function getAllFolders(): Promise<Folder[]> {
  try {
    const folders = await apiFetch<Folder[]>('/api/folders');
    // Sync to local cache
    if (folders.length > 0) {
      await db.folders.bulkPut(folders).catch(() => {});
    }
    return folders;
  } catch (err) {
    console.warn('Backend unreachable, using local fallback for folders:', err);
    await initializeLocalFallback();
    return db.folders.toArray();
  }
}

export async function addFolder(folder: Omit<Folder, 'createdAt'>): Promise<Folder> {
  try {
    const created = await apiFetch<Folder>('/api/folders', {
      method: 'POST',
      body: JSON.stringify(folder),
    });
    await db.folders.put(created).catch(() => {});
    return created;
  } catch (err) {
    console.warn('Backend unreachable, saving folder locally:', err);
    const f: Folder = { ...folder, createdAt: Date.now() };
    await db.folders.put(f);
    return f;
  }
}

export async function deleteFolder(id: string): Promise<void> {
  try {
    await apiFetch<void>(`/api/folders/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (err) {
    console.warn('Backend unreachable, deleting folder locally:', err);
  }
  await db.folders.delete(id).catch(() => {});
  const items = await db.items.where('folderId').equals(id).toArray().catch(() => []);
  for (const item of items) {
    await db.items.update(item.id, { folderId: 'generale' }).catch(() => {});
  }
}

export async function getAllItems(): Promise<MediaItem[]> {
  try {
    const items = await apiFetch<MediaItem[]>('/api/items');
    if (items.length > 0) {
      await db.items.bulkPut(items).catch(() => {});
    }
    return items;
  } catch (err) {
    console.warn('Backend unreachable, using local fallback for items:', err);
    await initializeLocalFallback();
    return db.items.toArray();
  }
}

export async function addItem(
  item: Omit<MediaItem, 'reactions' | 'timestamp'> & { reactions?: Partial<ReactionCounts>; timestamp?: number }
): Promise<MediaItem> {
  const payload = {
    ...item,
    timestamp: item.timestamp ?? Date.now(),
    reactions: {
      '❤️': item.reactions?.['❤️'] ?? 0,
      '🔥': item.reactions?.['🔥'] ?? 0,
      '😂': item.reactions?.['😂'] ?? 0,
      '🥂': item.reactions?.['🥂'] ?? 0,
      '🎉': item.reactions?.['🎉'] ?? 1
    }
  };
  try {
    const created = await apiFetch<MediaItem>('/api/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await db.items.put(created).catch(() => {});
    return created;
  } catch (err) {
    console.warn('Backend unreachable, saving item locally:', err);
    const newItem: MediaItem = payload as MediaItem;
    await db.items.put(newItem);
    return newItem;
  }
}

export async function updateItem(
  id: string,
  patch: Partial<Pick<MediaItem, 'folderId' | 'title' | 'caption' | 'tags' | 'audioTranscript'>>
): Promise<MediaItem | undefined> {
  try {
    const updated = await apiFetch<MediaItem>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    await db.items.put(updated).catch(() => {});
    return updated;
  } catch (err) {
    console.warn('Backend unreachable, updating item locally:', err);
    await db.items.update(id, patch).catch(() => {});
    return db.items.get(id);
  }
}

export async function deleteItem(id: string): Promise<void> {
  try {
    await apiFetch<void>(`/api/items/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (err) {
    console.warn('Backend unreachable, deleting item locally:', err);
  }
  await db.items.delete(id).catch(() => {});
}

export async function addReaction(id: string, emoji: keyof ReactionCounts): Promise<MediaItem | undefined> {
  try {
    const updated = await apiFetch<MediaItem>(
      `/api/items/${encodeURIComponent(id)}/reactions/${encodeURIComponent(emoji)}`,
      { method: 'POST' }
    );
    await db.items.put(updated).catch(() => {});
    return updated;
  } catch (err) {
    console.warn('Backend unreachable, updating reaction locally:', err);
    const item = await db.items.get(id);
    if (item) {
      item.reactions[emoji] = (item.reactions[emoji] || 0) + 1;
      await db.items.put(item);
      return item;
    }
    return undefined;
  }
}

export async function toggleFavorite(id: string): Promise<MediaItem | undefined> {
  try {
    const updated = await apiFetch<MediaItem>(`/api/items/${encodeURIComponent(id)}/favorite`, {
      method: 'POST',
    });
    await db.items.put(updated).catch(() => {});
    return updated;
  } catch (err) {
    console.warn('Backend unreachable, toggling favorite locally:', err);
    const item = await db.items.get(id);
    if (item) {
      item.isFavorite = !item.isFavorite;
      await db.items.put(item);
      return item;
    }
    return undefined;
  }
}
