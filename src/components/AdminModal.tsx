import React, { useState, useMemo } from 'react';
import { X, Shield, Trash2, Search, FolderPlus, Lock, Check, Sparkles } from 'lucide-react';
import type { Folder, MediaItem } from '../types';

interface AdminModalProps {
  isOpen: boolean;
  items: MediaItem[];
  folders: Folder[];
  onClose: () => void;
  onUpdateItem: (id: string, patch: Partial<Pick<MediaItem, 'folderId' | 'title' | 'caption' | 'audioTranscript'>>) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
  onOpenNewFolder: () => void;
}

const ADMIN_PIN = (import.meta as any).env?.VITE_ADMIN_PIN || '1818';

export const AdminModal: React.FC<AdminModalProps> = ({
  isOpen,
  items,
  folders,
  onClose,
  onUpdateItem,
  onDeleteItem,
  onDeleteFolder,
  onOpenNewFolder,
}) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [activeTab, setActiveTab] = useState<'items' | 'folders'>('items');
  const [search, setSearch] = useState('');
  const [folderFilter, setFolderFilter] = useState('all');
  const [savingId, setSavingId] = useState<string | null>(null);

  const stats = useMemo(() => ({
    total: items.length,
    photo: items.filter(i => i.type === 'photo').length,
    video: items.filter(i => i.type === 'video').length,
    audio: items.filter(i => i.type === 'audio').length,
    text: items.filter(i => i.type === 'text').length,
    folders: folders.length,
  }), [items, folders]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(item => {
      if (folderFilter !== 'all' && item.folderId !== folderFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        (item.caption?.toLowerCase().includes(q) ?? false) ||
        (item.audioTranscript?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [items, search, folderFilter]);

  if (!isOpen) return null;

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() === ADMIN_PIN) {
      setIsAuthenticated(true);
      setPinError(false);
    } else {
      setPinError(true);
    }
  };

  const handleMoveFolder = async (itemId: string, newFolderId: string) => {
    setSavingId(itemId);
    try {
      await onUpdateItem(itemId, { folderId: newFolderId });
    } finally {
      setSavingId(null);
    }
  };

  const typeEmoji = (type: MediaItem['type']) => {
    switch (type) {
      case 'photo': return '📷';
      case 'video': return '🎬';
      case 'audio': return '🎙️';
      case 'text':  return '💌';
    }
  };

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-panel" style={{ maxWidth: isAuthenticated ? 760 : 400, width: '95vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}>
        {/* Header */}
        <div style={{
          padding: '18px 22px',
          borderBottom: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: 'var(--surface)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 34, height: 34, borderRadius: 10,
              background: 'rgba(202, 138, 4, 0.14)', color: 'var(--gold-dark)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Shield size={18} />
            </div>
            <div>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)', margin: 0 }}>
                Pannello Admin
              </h2>
              <p style={{ fontSize: 12, color: 'var(--text-3)', margin: 0 }}>
                Gestione ricordi, cartelle e moderazione
              </p>
            </div>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Chiudi">
            <X size={18} color="var(--text-2)" />
          </button>
        </div>

        {/* Body */}
        {!isAuthenticated ? (
          <form onSubmit={handlePinSubmit} style={{ padding: '28px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ textAlign: 'center' }}>
              <Lock size={28} color="var(--gold)" style={{ margin: '0 auto 8px' }} />
              <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', margin: 0 }}>
                Inserisci il PIN Admin
              </p>
              <p style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4 }}>
                Default: <code style={{ background: 'var(--surface-2)', padding: '2px 6px', borderRadius: 4 }}>1818</code>
              </p>
            </div>
            <input
              type="password"
              value={pinInput}
              onChange={e => { setPinInput(e.target.value); setPinError(false); }}
              placeholder="PIN..."
              autoFocus
              style={{
                width: '100%', padding: '10px 14px', borderRadius: 10,
                border: `1px solid ${pinError ? '#ef4444' : 'var(--border-2)'}`,
                background: 'var(--surface-2)', color: 'var(--text)',
                fontSize: 16, textAlign: 'center', letterSpacing: '0.2em',
              }}
            />
            {pinError && (
              <p style={{ fontSize: 12, color: '#ef4444', textAlign: 'center', margin: 0 }}>
                PIN errato. Riprova.
              </p>
            )}
            <button type="submit" className="btn btn-gold" style={{ width: '100%', padding: '11px 16px', borderRadius: 10 }}>
              Accedi
            </button>
          </form>
        ) : (
          <div style={{ padding: '16px 22px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(95px, 1fr))', gap: 8 }}>
              {[
                { label: 'Totali', val: stats.total, emoji: '✦' },
                { label: 'Foto', val: stats.photo, emoji: '📷' },
                { label: 'Video', val: stats.video, emoji: '🎬' },
                { label: 'Audio', val: stats.audio, emoji: '🎙️' },
                { label: 'Dediche', val: stats.text, emoji: '💌' },
                { label: 'Cartelle', val: stats.folders, emoji: '📁' },
              ].map(s => (
                <div key={s.label} style={{
                  padding: '10px 12px', borderRadius: 10,
                  background: 'var(--surface-2)', border: '1px solid var(--border)',
                  textAlign: 'center',
                }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>{s.emoji} {s.val}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{s.label}</div>
                </div>
              ))}
            </div>

            {/* Tabs */}
            <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
              <button
                type="button"
                onClick={() => setActiveTab('items')}
                className={activeTab === 'items' ? 'btn btn-gold' : 'btn'}
                style={{ padding: '7px 14px', fontSize: 13, borderRadius: 8 }}
              >
                Ricordi ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('folders')}
                className={activeTab === 'folders' ? 'btn btn-gold' : 'btn'}
                style={{ padding: '7px 14px', fontSize: 13, borderRadius: 8 }}
              >
                Cartelle ({folders.length})
              </button>
            </div>

            {activeTab === 'items' ? (
              <>
                {/* Search & Filter */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative', flex: '1 1 200px' }}>
                    <Search size={14} color="var(--text-3)" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="Cerca per titolo, autore, trascrizione..."
                      style={{
                        width: '100%', padding: '8px 12px 8px 32px', borderRadius: 8,
                        border: '1px solid var(--border-2)', background: 'var(--surface-2)',
                        color: 'var(--text)', fontSize: 13,
                      }}
                    />
                  </div>
                  <select
                    value={folderFilter}
                    onChange={e => setFolderFilter(e.target.value)}
                    style={{
                      padding: '8px 12px', borderRadius: 8,
                      border: '1px solid var(--border-2)', background: 'var(--surface-2)',
                      color: 'var(--text)', fontSize: 13,
                    }}
                  >
                    <option value="all">Tutte le cartelle</option>
                    {folders.map(f => (
                      <option key={f.id} value={f.id}>{f.icon} {f.name}</option>
                    ))}
                  </select>
                </div>

                {/* Items list */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {filteredItems.length === 0 ? (
                    <p style={{ textAlign: 'center', color: 'var(--text-3)', fontSize: 13, padding: 24 }}>
                      Nessun ricordo trovato.
                    </p>
                  ) : filteredItems.map(item => (
                    <div key={item.id} style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                      padding: '10px 12px', borderRadius: 10,
                      background: 'var(--surface-2)', border: '1px solid var(--border)',
                      flexWrap: 'wrap',
                    }}>
                      <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {typeEmoji(item.type)} {item.title}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                          di {item.author} · {new Date(item.timestamp).toLocaleDateString('it-IT')}
                          {item.detectedCategory && (
                            <span style={{ marginLeft: 6, color: 'var(--gold-dark)' }}>
                              <Sparkles size={10} style={{ display: 'inline', verticalAlign: 'middle' }} /> {item.detectedCategory}
                            </span>
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <select
                          value={item.folderId}
                          disabled={savingId === item.id}
                          onChange={e => handleMoveFolder(item.id, e.target.value)}
                          style={{
                            padding: '5px 8px', borderRadius: 6,
                            border: '1px solid var(--border-2)', background: 'var(--surface)',
                            color: 'var(--text)', fontSize: 12,
                          }}
                        >
                          {folders.map(f => (
                            <option key={f.id} value={f.id}>{f.icon} {f.name}</option>
                          ))}
                        </select>
                        {savingId === item.id && <Check size={14} color="#10b981" />}
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Eliminare "${item.title}"?`)) {
                              onDeleteItem(item.id);
                            }
                          }}
                          title="Elimina ricordo"
                          style={{
                            background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444',
                            border: 'none', borderRadius: 6, padding: 6, cursor: 'pointer',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={onOpenNewFolder}
                    className="btn btn-gold"
                    style={{ padding: '7px 14px', fontSize: 13, borderRadius: 8, display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    <FolderPlus size={14} /> Nuova Cartella
                  </button>
                </div>
                {folders.map(f => {
                  const count = items.filter(i => i.folderId === f.id).length;
                  return (
                    <div key={f.id} style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      padding: '10px 12px', borderRadius: 10,
                      background: 'var(--surface-2)', border: '1px solid var(--border)',
                    }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                          {f.icon} {f.name} <span style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 400 }}>({count} ricordi)</span>
                        </div>
                        {f.description && (
                          <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{f.description}</div>
                        )}
                      </div>
                      {!f.isDefault && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Eliminare la cartella "${f.name}"? I ricordi verranno spostati in Momenti & Dediche.`)) {
                              onDeleteFolder(f.id);
                            }
                          }}
                          style={{
                            background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444',
                            border: 'none', borderRadius: 6, padding: 6, cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
