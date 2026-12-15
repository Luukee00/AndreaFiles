import React, { useMemo, useState } from 'react';
import { X, Shield, Trash2, Search, FolderPlus, Lock, Pencil, ImagePlus, Heart, Sparkles } from 'lucide-react';
import type { Folder, MediaItem } from '../types';

type ItemPatch = Partial<Omit<MediaItem, 'id'>>;
interface AdminModalProps {
  isOpen: boolean; items: MediaItem[]; folders: Folder[]; onClose: () => void;
  onUpdateItem: (id: string, patch: ItemPatch) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>; onDeleteFolder: (id: string) => Promise<void>;
  onOpenNewFolder: () => void; onOpenUpload: () => void; onEditFolder: (folder: Folder) => void;
}

const ADMIN_PIN = (import.meta as any).env?.VITE_ADMIN_PIN || '1818';
const typeNames: Record<MediaItem['type'], string> = { photo: 'Foto', video: 'Video', audio: 'Audio', text: 'Dedica' };
const toLocalDateTime = (time: number) => {
  const date = new Date(time - new Date(time).getTimezoneOffset() * 60000);
  return date.toISOString().slice(0, 16);
};

export const AdminModal: React.FC<AdminModalProps> = ({ isOpen, items, folders, onClose, onUpdateItem, onDeleteItem, onDeleteFolder, onOpenNewFolder, onOpenUpload, onEditFolder }) => {
  const [authenticated, setAuthenticated] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState(false);
  const [tab, setTab] = useState<'items' | 'folders'>('items');
  const [query, setQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState('all');
  const [editing, setEditing] = useState<MediaItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return items.filter(item => (folderFilter === 'all' || item.folderId === folderFilter) && (!term || [item.title, item.author, item.caption, item.audioTranscript, ...(item.tags ?? [])].some(value => value?.toLocaleLowerCase().includes(term))));
  }, [items, query, folderFilter]);
  if (!isOpen) return null;

  const field: React.CSSProperties = { width: '100%', padding: '9px 11px', borderRadius: 9, border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--text)', font: 'inherit', fontSize: 13 };
  const label: React.CSSProperties = { display: 'block', marginBottom: 5, color: 'var(--text-2)', fontSize: 11, fontWeight: 700 };
  const saveItem = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!editing || saving) return;
    setSaving(true); setError('');
    const data = new FormData(event.currentTarget);
    const patch: ItemPatch = {
      title: String(data.get('title')).trim(), author: String(data.get('author')).trim(),
      type: data.get('type') as MediaItem['type'], folderId: String(data.get('folderId')),
      caption: String(data.get('caption')).trim() || undefined,
      audioTranscript: String(data.get('audioTranscript')).trim() || undefined,
      tags: String(data.get('tags')).split(',').map(tag => tag.trim()).filter(Boolean),
      detectedCategory: String(data.get('detectedCategory')).trim() || undefined,
      timestamp: new Date(String(data.get('timestamp'))).getTime(), isFavorite: data.get('isFavorite') === 'on',
    };
    const file = (data.get('media') as File | null);
    try {
      if (file?.size) {
        patch.dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Lettura file non riuscita')); reader.readAsDataURL(file); });
        patch.type = file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'photo';
        patch.thumbnailUrl = undefined;
      }
      await onUpdateItem(editing.id, patch); setEditing(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Salvataggio non riuscito.'); }
    finally { setSaving(false); }
  };

  return <div className="modal-backdrop" onClick={event => { if (event.target === event.currentTarget && !editing) onClose(); }}>
    <section className="modal-content" role="dialog" aria-modal="true" aria-label="Pannello amministratore" style={{ width: '100%', maxWidth: authenticated ? 860 : 410, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
      <header style={{ padding: '17px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 11 }}>
        <div style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', color: 'var(--gold-dark)', background: 'var(--gold-light)' }}><Shield size={19} /></div>
        <div style={{ flex: 1 }}><h2 style={{ fontSize: 16 }}>Pannello Admin</h2><p style={{ margin: '2px 0 0', color: 'var(--text-3)', fontSize: 12 }}>Gestisci ricordi e cartelle condivise</p></div>
        <button className="btn-icon" onClick={onClose} aria-label="Chiudi"><X size={18} /></button>
      </header>

      {!authenticated ? <form onSubmit={event => { event.preventDefault(); const valid = pin.trim() === ADMIN_PIN; setAuthenticated(valid); setPinError(!valid); }} style={{ padding: 26, display: 'grid', gap: 15 }}>
        <div style={{ textAlign: 'center' }}><Lock size={26} color="var(--gold)" /><h3 style={{ marginTop: 8, fontSize: 15 }}>Accesso amministratore</h3><p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-3)' }}>Inserisci il PIN per modificare i contenuti.</p></div>
        <input aria-label="PIN Admin" type="password" autoFocus value={pin} onChange={event => { setPin(event.target.value); setPinError(false); }} style={{ ...field, textAlign: 'center', letterSpacing: '.25em' }} />
        {pinError && <p role="alert" style={{ margin: 0, textAlign: 'center', color: '#b42318', fontSize: 12 }}>PIN errato. Riprova.</p>}
        <button className="btn btn-gold" type="submit">Accedi</button>
      </form> : <div style={{ overflowY: 'auto', padding: 18, display: 'grid', gap: 15 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
          {[['Ricordi', items.length], ['Foto', items.filter(i => i.type === 'photo').length], ['Video', items.filter(i => i.type === 'video').length], ['Audio', items.filter(i => i.type === 'audio').length], ['Cartelle', folders.length]].map(([name, count]) => <div key={name} style={{ border: '1px solid var(--border)', background: 'var(--surface-2)', borderRadius: 11, padding: '10px 12px' }}><strong style={{ display: 'block', fontSize: 18 }}>{count}</strong><span style={{ color: 'var(--text-3)', fontSize: 11 }}>{name}</span></div>)}
        </div>
        <nav style={{ display: 'flex', gap: 7, borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
          {(['items', 'folders'] as const).map(key => <button key={key} className={tab === key ? 'btn btn-gold' : 'btn btn-ghost'} onClick={() => setTab(key)}>{key === 'items' ? `Ricordi · ${items.length}` : `Cartelle · ${folders.length}`}</button>)}
        </nav>
        {tab === 'items' ? <>
          <div style={{ display: 'flex', gap: 8 }}><div style={{ position: 'relative', flex: 1 }}><Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} /><input aria-label="Cerca ricordi" value={query} onChange={event => setQuery(event.target.value)} placeholder="Cerca titolo, autore o contenuto" style={{ ...field, paddingLeft: 32 }} /></div><select aria-label="Filtra cartella" value={folderFilter} onChange={event => setFolderFilter(event.target.value)} style={{ ...field, width: 'auto' }}><option value="all">Tutte le cartelle</option>{folders.map(folder => <option key={folder.id} value={folder.id}>{folder.icon} {folder.name}</option>)}</select><button className="btn btn-gold" onClick={onOpenUpload}><Sparkles size={14} /> Nuovo ricordo</button></div>
          <div style={{ display: 'grid', gap: 8 }}>{filtered.map(item => <article key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: 11, border: '1px solid var(--border)', borderRadius: 12, background: 'var(--surface)' }}>
            <div style={{ width: 44, height: 44, borderRadius: 9, overflow: 'hidden', flexShrink: 0, display: 'grid', placeItems: 'center', background: 'var(--surface-2)', fontSize: 21 }}>{item.thumbnailUrl || (item.type === 'photo' ? item.dataUrl : undefined) ? <img src={item.thumbnailUrl || item.dataUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : ({photo:'📷', video:'🎬', audio:'🎙️', text:'💌'}[item.type])}</div>
            <div style={{ flex: 1, minWidth: 0 }}><strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13 }}>{item.title}</strong><span style={{ color: 'var(--text-3)', fontSize: 11 }}>{typeNames[item.type]} · {item.author} · {new Date(item.timestamp).toLocaleDateString('it-IT')}</span>{item.caption && <p style={{ margin: '3px 0 0', color: 'var(--text-2)', fontSize: 11, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{item.caption}</p>}</div>
            {item.isFavorite && <Heart size={15} fill="#e85d75" color="#e85d75" />}
            <button type="button" className="btn-icon" aria-label={`Modifica ${item.title}`} title="Modifica ricordo" onClick={() => { setEditing(item); setError(''); }}><Pencil size={16} /></button>
            <button type="button" className="btn-icon" aria-label={`Elimina ${item.title}`} title="Elimina ricordo" style={{ color: '#c2413b' }} onClick={() => { if (confirm(`Eliminare “${item.title}”?`)) void onDeleteItem(item.id).catch(cause => alert(cause instanceof Error ? cause.message : 'Eliminazione non riuscita.')); }}><Trash2 size={16} /></button>
          </article>)}{filtered.length === 0 && <p style={{ textAlign: 'center', padding: 22, color: 'var(--text-3)' }}>Nessun ricordo trovato.</p>}</div>
        </> : <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><div><h3 style={{ fontSize: 14 }}>Le tue cartelle</h3><p style={{ margin: '3px 0 0', color: 'var(--text-3)', fontSize: 12 }}>Puoi modificare o rimuovere anche quelle predefinite.</p></div><button className="btn btn-gold" onClick={onOpenNewFolder}><FolderPlus size={15} /> Nuova cartella</button></div>
          <div style={{ display: 'grid', gap: 8 }}>{folders.map(folder => { const count = items.filter(item => item.folderId === folder.id).length; return <article key={folder.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 12, background: 'var(--surface)' }}><div style={{ width: 40, height: 40, borderRadius: 11, display: 'grid', placeItems: 'center', background: `${folder.color}18`, color: folder.color, fontSize: 20 }}>{folder.icon}</div><div style={{ flex: 1, minWidth: 0 }}><strong style={{ fontSize: 13 }}>{folder.name}</strong><span style={{ marginLeft: 8, color: 'var(--text-3)', fontSize: 11 }}>{count} ricordi {folder.isDefault ? '· predefinita' : ''}</span>{folder.description && <p style={{ margin: '2px 0 0', color: 'var(--text-3)', fontSize: 11 }}>{folder.description}</p>}</div><button className="btn-icon" aria-label={`Modifica ${folder.name}`} title="Modifica cartella" onClick={() => onEditFolder(folder)}><Pencil size={16} /></button><button className="btn-icon" aria-label={`Elimina ${folder.name}`} title="Elimina cartella" disabled={folders.length < 2} style={{ color: '#c2413b', opacity: folders.length < 2 ? .4 : 1 }} onClick={() => { if (confirm(`Eliminare “${folder.name}”? I ricordi verranno spostati nella prima cartella rimasta.`)) void onDeleteFolder(folder.id).catch(cause => alert(cause instanceof Error ? cause.message : 'Eliminazione non riuscita.')); }}><Trash2 size={16} /></button></article>; })}</div>
        </>}
      </div>}

      {editing && <div className="modal-backdrop" style={{ zIndex: 60 }} onClick={event => { if (event.target === event.currentTarget && !saving) setEditing(null); }}><section className="modal-content" role="dialog" aria-modal="true" aria-label="Modifica ricordo" style={{ width: '100%', maxWidth: 560, maxHeight: '92vh', overflowY: 'auto' }}>
        <header style={{ display: 'flex', alignItems: 'center', padding: '15px 19px', borderBottom: '1px solid var(--border)' }}><div style={{ flex: 1 }}><h3 style={{ fontSize: 16 }}>Modifica ricordo</h3><p style={{ margin: '2px 0 0', color: 'var(--text-3)', fontSize: 11 }}>Le modifiche saranno visibili a tutti.</p></div><button type="button" className="btn-icon" onClick={() => setEditing(null)} aria-label="Chiudi"><X size={18} /></button></header>
        <form key={editing.id} onSubmit={saveItem} style={{ padding: 19, display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><label><span style={label}>Titolo</span><input name="title" required defaultValue={editing.title} style={field} /></label><label><span style={label}>Autore</span><input name="author" required defaultValue={editing.author} style={field} /></label></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><label><span style={label}>Tipo</span><select name="type" defaultValue={editing.type} style={field}>{Object.entries(typeNames).map(([type, name]) => <option key={type} value={type}>{name}</option>)}</select></label><label><span style={label}>Cartella</span><select name="folderId" defaultValue={editing.folderId} style={field}>{folders.map(folder => <option key={folder.id} value={folder.id}>{folder.icon} {folder.name}</option>)}</select></label></div>
          <label><span style={label}>Didascalia / testo</span><textarea name="caption" rows={3} defaultValue={editing.caption ?? ''} style={{ ...field, resize: 'vertical' }} /></label>
          {editing.type === 'audio' && <label><span style={label}>Trascrizione audio</span><textarea name="audioTranscript" rows={3} defaultValue={editing.audioTranscript ?? ''} style={{ ...field, resize: 'vertical' }} /></label>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><label><span style={label}>Tag, separati da virgola</span><input name="tags" defaultValue={editing.tags?.join(', ') ?? ''} style={field} /></label><label><span style={label}>Categoria</span><input name="detectedCategory" defaultValue={editing.detectedCategory ?? ''} style={field} /></label></div>
          <label><span style={label}>Data</span><input name="timestamp" type="datetime-local" defaultValue={toLocalDateTime(editing.timestamp)} style={field} /></label>
          {editing.type !== 'text' && <label><span style={label}><ImagePlus size={13} style={{ verticalAlign: 'middle' }} /> Sostituisci file (facoltativo)</span><input name="media" type="file" accept={editing.type === 'photo' ? 'image/*' : editing.type === 'video' ? 'video/*' : 'audio/*'} style={field} /></label>}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-2)', fontSize: 13 }}><input name="isFavorite" type="checkbox" defaultChecked={editing.isFavorite} /> <Heart size={14} /> In evidenza</label>
          {error && <p role="alert" style={{ margin: 0, color: '#b42318', fontSize: 12 }}>{error}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}><button type="button" className="btn btn-ghost" onClick={() => setEditing(null)} disabled={saving}>Annulla</button><button type="submit" className="btn btn-gold" disabled={saving}><Sparkles size={14} />{saving ? 'Salvataggio…' : 'Salva modifiche'}</button></div>
        </form></section></div>}
    </section>
  </div>;
};
