import React, { useEffect, useState } from 'react';
import { FolderPlus, X, Sparkles } from 'lucide-react';
import type { Folder } from '../types';

interface NewFolderModalProps {
  isOpen: boolean;
  initialFolder?: Folder | null;
  onClose: () => void;
  onCreateFolder: (folder: Omit<Folder, 'createdAt'>) => Promise<void>;
}

const EMOJIS = ['📁', '🏖️', '🏔️', '🍾', '📚', '⚽', '👶', '✨', '🚗', '🍕', '🎮', '⛺', '✈️', '🎸', '🐶', '🎉', '🍻', '🎓', '🌅', '🎂', '💌', '🏆'];
const COLORS = [
  { label: 'Oceano', color: '#0ea5e9', gradient: 'from-cyan-500/20 to-blue-600/20' },
  { label: 'Bosco', color: '#10b981', gradient: 'from-emerald-500/20 to-teal-700/20' },
  { label: 'Sole', color: '#f59e0b', gradient: 'from-amber-500/20 to-orange-600/20' },
  { label: 'Lavanda', color: '#8b5cf6', gradient: 'from-purple-500/20 to-indigo-600/20' },
  { label: 'Corallo', color: '#f43f5e', gradient: 'from-rose-500/20 to-pink-600/20' },
  { label: 'Prugna', color: '#7c3aed', gradient: 'from-violet-500/20 to-fuchsia-600/20' },
];

export const NewFolderModal: React.FC<NewFolderModalProps> = ({ isOpen, initialFolder, onClose, onCreateFolder }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [emoji, setEmoji] = useState('📁');
  const [color, setColor] = useState(COLORS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setName(initialFolder?.name ?? '');
    setDescription(initialFolder?.description ?? '');
    setEmoji(initialFolder?.icon ?? '📁');
    setColor(COLORS.find(option => option.color === initialFolder?.color) ?? COLORS[0]);
    setError('');
  }, [isOpen, initialFolder]);

  if (!isOpen) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await onCreateFolder({
        id: initialFolder?.id ?? `folder-${crypto.randomUUID()}`,
        name: name.trim(), icon: emoji, description: description.trim() || undefined,
        color: color.color, bgGradient: color.gradient, isDefault: initialFolder?.isDefault ?? false,
      });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Non è stato possibile salvare la cartella.');
    } finally { setSaving(false); }
  };

  const fieldStyle: React.CSSProperties = { width: '100%', padding: '11px 13px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--text)', font: 'inherit', fontSize: 14, outlineColor: 'var(--gold)' };
  const labelStyle: React.CSSProperties = { display: 'block', marginBottom: 7, color: 'var(--text-2)', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.08em' };

  return (
    <div className="modal-backdrop" onClick={event => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="folder-modal-title" className="modal-content" style={{ width: '100%', maxWidth: 480, maxHeight: '90vh', overflowY: 'auto' }}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 13, padding: '20px 22px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ width: 42, height: 42, borderRadius: 13, display: 'grid', placeItems: 'center', background: 'var(--gold-light)', color: 'var(--gold-dark)' }}><FolderPlus size={20} /></div>
          <div style={{ flex: 1 }}><h2 id="folder-modal-title" style={{ fontSize: 17 }}>{initialFolder ? 'Modifica cartella' : 'Crea una cartella'}</h2><p style={{ margin: '3px 0 0', color: 'var(--text-3)', fontSize: 12 }}>Organizza i ricordi con un nome e un colore.</p></div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Chiudi"><X size={18} /></button>
        </header>
        <form onSubmit={submit} style={{ padding: 22, display: 'grid', gap: 18 }}>
          <div><label style={labelStyle} htmlFor="folder-name">Nome cartella</label><input id="folder-name" autoFocus required maxLength={60} value={name} onChange={event => setName(event.target.value)} placeholder="Es. Estate in Sicilia" style={fieldStyle} /></div>
          <div><label style={labelStyle}>Scegli un’icona</label><div style={{ display: 'grid', gridTemplateColumns: 'repeat(11, minmax(0, 1fr))', gap: 5 }}>
            {EMOJIS.map(icon => <button key={icon} type="button" aria-label={`Icona ${icon}`} aria-pressed={emoji === icon} onClick={() => setEmoji(icon)} style={{ height: 35, borderRadius: 9, border: emoji === icon ? '2px solid var(--gold)' : '1px solid var(--border)', background: emoji === icon ? 'var(--gold-light)' : 'var(--surface)', fontSize: 17, cursor: 'pointer' }}>{icon}</button>)}
          </div></div>
          <div><label style={labelStyle}>Colore</label><div style={{ display: 'flex', gap: 11, flexWrap: 'wrap' }}>
            {COLORS.map(option => <button key={option.label} type="button" aria-label={`Colore ${option.label}`} aria-pressed={color.color === option.color} onClick={() => setColor(option)} style={{ width: 32, height: 32, borderRadius: 99, background: option.color, border: 'none', cursor: 'pointer', outline: color.color === option.color ? '3px solid var(--surface)' : 'none', boxShadow: color.color === option.color ? `0 0 0 5px ${option.color}55` : 'none' }} />)}
          </div></div>
          <div><label style={labelStyle} htmlFor="folder-description">Descrizione <span style={{ fontWeight: 400, textTransform: 'none' }}>· facoltativa</span></label><textarea id="folder-description" maxLength={180} value={description} onChange={event => setDescription(event.target.value)} placeholder="Aggiungi un dettaglio per ricordare cosa raccoglie" rows={3} style={{ ...fieldStyle, resize: 'vertical' }} /></div>
          {error && <p role="alert" style={{ margin: 0, padding: 10, borderRadius: 8, color: '#b42318', background: '#fef3f2', fontSize: 12 }}>{error}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 9, paddingTop: 4 }}><button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>Annulla</button><button type="submit" className="btn btn-gold" disabled={!name.trim() || saving}>{saving ? 'Salvataggio…' : <><Sparkles size={15} />{initialFolder ? 'Salva modifiche' : 'Crea cartella'}</>}</button></div>
        </form>
      </section>
    </div>
  );
};
