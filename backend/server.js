const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const { del, issueSignedToken } = require('@vercel/blob');
const { handleUploadPresigned } = require('@vercel/blob/client');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

app.get('/api/blob-status', (_req, res) => {
  res.json({ configured: Boolean(process.env.BLOB_STORE_ID && process.env.BLOB_WEBHOOK_PUBLIC_KEY) });
});

app.post('/api/blob-upload', async (req, res) => {
  if (!process.env.BLOB_STORE_ID || !process.env.BLOB_WEBHOOK_PUBLIC_KEY) {
    return res.status(503).json({ error: 'Video storage non configurato: collega un Vercel Blob Store al progetto.' });
  }
  try {
    const result = await handleUploadPresigned({
      body: req.body,
      request: req,
      getSignedToken: async pathname => ({
        token: await issueSignedToken({
          pathname,
          operations: ['put'],
          allowedContentTypes: ['video/*'],
          maximumSizeInBytes: 250 * 1024 * 1024,
        }),
        urlOptions: {
          addRandomSuffix: true,
          cacheControlMaxAge: 60 * 60 * 24 * 30,
        },
      }),
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY,
    });
    res.json(result);
  } catch (error) {
    console.error('Error authorizing video upload:', error);
    res.status(400).json({ error: 'Non è stato possibile autorizzare il caricamento del video.' });
  }
});

function mapFolderRow(row) {
  if (!row) return row;
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    description: row.description,
    color: row.color,
    bgGradient: row.bggradient ?? row.bgGradient ?? 'from-amber-500/20 to-orange-600/20',
    isDefault: row.isdefault ?? row.isDefault ?? false,
    createdAt: Number(row.createdat ?? row.createdAt ?? Date.now()),
  };
}

function mapItemRow(row) {
  if (!row) return row;
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    caption: row.caption ?? undefined,
    author: row.author,
    folderId: row.folderid ?? row.folderId ?? 'generale',
    tags: row.tags || [],
    timestamp: Number(row.timestamp ?? Date.now()),
    dataUrl: row.dataurl ?? row.dataUrl ?? undefined,
    thumbnailUrl: row.thumbnailurl ?? row.thumbnailUrl ?? undefined,
    audioDuration: row.audioduration ?? row.audioDuration ?? undefined,
    audioTranscript: row.audiotranscript ?? row.audioTranscript ?? undefined,
    isTranscribing: row.istranscribing ?? row.isTranscribing ?? false,
    reactions: typeof row.reactions === 'string' ? JSON.parse(row.reactions) : (row.reactions || { '❤️': 0, '🔥': 0, '😂': 0, '🥂': 0, '🎉': 1 }),
    isFavorite: row.isfavorite ?? row.isFavorite ?? false,
    detectedCategory: row.detectedcategory ?? row.detectedCategory ?? undefined,
    aiSuggestedFolder: row.aisuggestedfolder ?? row.aiSuggestedFolder ?? undefined,
  };
}

function isVercelBlobUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).hostname.endsWith('.blob.vercel-storage.com');
  } catch {
    return false;
  }
}

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Initialize database tables
async function initializeDatabase() {
  try {
    // Create folders table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS folders (
        id VARCHAR(255) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        icon VARCHAR(255),
        description TEXT,
        color VARCHAR(255),
        bgGradient TEXT,
        isDefault BOOLEAN DEFAULT false,
        createdAt BIGINT
      )
    `);

    // Create items table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS items (
        id VARCHAR(255) PRIMARY KEY,
        type VARCHAR(50) NOT NULL,
        title VARCHAR(255) NOT NULL,
        caption TEXT,
        author VARCHAR(255) NOT NULL,
        folderId VARCHAR(255),
        tags TEXT[], -- PostgreSQL array type
        timestamp BIGINT,
        dataUrl TEXT,
        thumbnailUrl TEXT,
        audioDuration INTEGER,
        audioTranscript TEXT,
        isTranscribing BOOLEAN DEFAULT false,
        reactions JSONB DEFAULT '{"❤️": 0, "🔥": 0, "😂": 0, "🥂": 0, "🎉": 1}',
        isFavorite BOOLEAN DEFAULT false,
        detectedCategory VARCHAR(255),
        aiSuggestedFolder VARCHAR(255)
      )
    `);

    // Insert default folders if they don't exist
    const defaultFolders = [
      { id: 'mare', name: 'Mare & Spiaggia', icon: '🏖️', description: 'Vacanze estive, tuffi e serate sulla spiaggia', color: '#0ea5e9', bgGradient: 'from-cyan-500/20 to-blue-600/20', isDefault: true, createdAt: 1 },
      { id: 'montagna', name: 'Montagna & Trekking', icon: '🏔️', description: 'Vette, sci e rifugi', color: '#10b981', bgGradient: 'from-emerald-500/20 to-teal-700/20', isDefault: true, createdAt: 2 },
      { id: 'feste', name: 'Feste & Serate', icon: '🍾', description: 'Serate leggendarie e brindisi', color: '#f59e0b', bgGradient: 'from-amber-500/20 to-orange-600/20', isDefault: true, createdAt: 3 },
      { id: 'scuola', name: 'Scuola & Cazzeggio', icon: '📚', description: 'Anni tra i banchi e risate', color: '#8b5cf6', bgGradient: 'from-purple-500/20 to-indigo-600/20', isDefault: true, createdAt: 4 },
      { id: 'sport', name: 'Sport & Calcetto', icon: '⚽', description: 'Tornei e gol storici', color: '#ef4444', bgGradient: 'from-rose-500/20 to-red-600/20', isDefault: true, createdAt: 5 },
      { id: 'infanzia', name: 'Ricordi di Infanzia', icon: '👶', description: 'I primi anni assieme', color: '#ec4899', bgGradient: 'from-pink-500/20 to-rose-400/20', isDefault: true, createdAt: 6 },
      { id: 'generale', name: 'Momenti & Dediche', icon: '✨', description: 'Pensieri liberi e foto spontanee', color: '#eab308', bgGradient: 'from-yellow-500/20 to-amber-600/20', isDefault: true, createdAt: 7 }
    ];

    const existingFolders = await pool.query('SELECT id FROM folders LIMIT 1');
    if (existingFolders.rows.length === 0) {
      for (const folder of defaultFolders) {
        await pool.query(
          'INSERT INTO folders (id, name, icon, description, color, bgGradient, isDefault, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [folder.id, folder.name, folder.icon, folder.description, folder.color, folder.bgGradient, folder.isDefault, folder.createdAt]
        );
      }
    }

    console.log('Database initialized successfully');
  } catch (error) {
    console.error('Error initializing database:', error);
  }
}

// API Routes

// Folders
app.get('/api/folders', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM folders ORDER BY createdAt');
    res.json(result.rows.map(mapFolderRow));
  } catch (error) {
    console.error('Error fetching folders:', error);
    res.status(500).json({ error: 'Failed to fetch folders' });
  }
});

app.post('/api/folders', async (req, res) => {
  try {
    const { id, name, icon, description, color, bgGradient, isDefault } = req.body;
    const createdAt = Date.now();

    const result = await pool.query(
      'INSERT INTO folders (id, name, icon, description, color, bgGradient, isDefault, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
      [id, name, icon, description, color, bgGradient, isDefault || false, createdAt]
    );

    res.json(mapFolderRow(result.rows[0]));
  } catch (error) {
    console.error('Error adding folder:', error);
    res.status(500).json({ error: 'Failed to add folder' });
  }
});

app.patch('/api/folders/:id', async (req, res) => {
  try {
    const fields = { name: 'name', icon: 'icon', description: 'description', color: 'color', bgGradient: 'bgGradient' };
    const updates = [];
    const values = [];
    for (const [key, column] of Object.entries(fields)) {
      if (req.body[key] !== undefined) {
        values.push(req.body[key]);
        updates.push(`${column} = $${values.length}`);
      }
    }
    if (!updates.length) return res.status(400).json({ error: 'No fields to update' });
    values.push(req.params.id);
    const result = await pool.query(`UPDATE folders SET ${updates.join(', ')} WHERE id = $${values.length} RETURNING *`, values);
    if (!result.rows.length) return res.status(404).json({ error: 'Folder not found' });
    res.json(mapFolderRow(result.rows[0]));
  } catch (error) {
    console.error('Error updating folder:', error);
    res.status(500).json({ error: 'Failed to update folder' });
  }
});

app.delete('/api/folders/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const destination = await pool.query('SELECT id FROM folders WHERE id <> $1 ORDER BY createdAt LIMIT 1', [id]);
    if (!destination.rows.length) return res.status(400).json({ error: 'At least one folder must remain' });

    await pool.query('UPDATE items SET folderId = $1 WHERE folderId = $2', [destination.rows[0].id, id]);

    // Then delete the folder
    await pool.query('DELETE FROM folders WHERE id = $1', [id]);

    res.status(204).send();
  } catch (error) {
    console.error('Error deleting folder:', error);
    res.status(500).json({ error: 'Failed to delete folder' });
  }
});

// Items
app.get('/api/items', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM items ORDER BY timestamp DESC');
    res.json(result.rows.map(mapItemRow));
  } catch (error) {
    console.error('Error fetching items:', error);
    res.status(500).json({ error: 'Failed to fetch items' });
  }
});

app.post('/api/items', async (req, res) => {
  try {
    const {
      id,
      type,
      title,
      caption,
      author,
      folderId,
      tags,
      timestamp,
      dataUrl,
      thumbnailUrl,
      audioDuration,
      audioTranscript,
      isTranscribing,
      reactions,
      isFavorite,
      detectedCategory,
      aiSuggestedFolder
    } = req.body;

    const itemId = id || `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const itemTimestamp = timestamp || Date.now();
    const itemReactions = reactions || { '❤️': 0, '🔥': 0, '😂': 0, '🥂': 0, '🎉': 1 };

    const result = await pool.query(
      `INSERT INTO items (
        id, type, title, caption, author, folderId, tags, timestamp,
        dataUrl, thumbnailUrl, audioDuration, audioTranscript, isTranscribing,
        reactions, isFavorite, detectedCategory, aiSuggestedFolder
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
      ) RETURNING *`,
      [
        itemId,
        type,
        title,
        caption || null,
        author,
        folderId || 'generale',
        tags || [],
        itemTimestamp,
        dataUrl || null,
        thumbnailUrl || null,
        audioDuration || null,
        audioTranscript || null,
        isTranscribing || false,
        JSON.stringify(itemReactions),
        isFavorite || false,
        detectedCategory || null,
        aiSuggestedFolder || null
      ]
    );

    res.json(mapItemRow(result.rows[0]));
  } catch (error) {
    console.error('Error adding item:', error);
    res.status(500).json({ error: 'Failed to add item' });
  }
});

app.patch('/api/items/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const allowed = {
      folderId: 'folderId', title: 'title', caption: 'caption', tags: 'tags', audioTranscript: 'audioTranscript',
      author: 'author', type: 'type', timestamp: 'timestamp', isFavorite: 'isFavorite',
      detectedCategory: 'detectedCategory', aiSuggestedFolder: 'aiSuggestedFolder', audioDuration: 'audioDuration',
      dataUrl: 'dataUrl', thumbnailUrl: 'thumbnailUrl', isTranscribing: 'isTranscribing',
    };
    const updates = [];
    const values = [];
    for (const [key, column] of Object.entries(allowed)) {
      if (req.body[key] !== undefined) {
        values.push(req.body[key]);
        updates.push(`${column} = $${values.length}`);
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    values.push(id);
    const result = await pool.query(
      `UPDATE items SET ${updates.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    res.json(mapItemRow(result.rows[0]));
  } catch (error) {
    console.error('Error updating item:', error);
    res.status(500).json({ error: 'Failed to update item' });
  }
});

app.delete('/api/items/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await pool.query('SELECT dataUrl, thumbnailUrl FROM items WHERE id = $1', [id]);
    await pool.query('DELETE FROM items WHERE id = $1', [id]);
    if (process.env.BLOB_STORE_ID && existing.rows[0]) {
      const blobUrls = [existing.rows[0].dataurl ?? existing.rows[0].dataUrl, existing.rows[0].thumbnailurl ?? existing.rows[0].thumbnailUrl].filter(isVercelBlobUrl);
      for (const url of new Set(blobUrls)) {
        try { await del(url); }
        catch (error) { console.error('Could not remove media blob:', error); }
      }
    }
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting item:', error);
    res.status(500).json({ error: 'Failed to delete item' });
  }
});

app.post('/api/items/:id/reactions/:emoji', async (req, res) => {
  try {
    const { id, emoji } = req.params;

    // Get current item
    const result = await pool.query('SELECT reactions FROM items WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const reactions = result.rows[0].reactions;
    reactions[emoji] = (reactions[emoji] || 0) + 1;

    // Update item
    await pool.query(
      'UPDATE items SET reactions = $1 WHERE id = $2',
      [JSON.stringify(reactions), id]
    );

    // Get updated item
    const updatedResult = await pool.query('SELECT * FROM items WHERE id = $1', [id]);
    res.json(mapItemRow(updatedResult.rows[0]));
  } catch (error) {
    console.error('Error adding reaction:', error);
    res.status(500).json({ error: 'Failed to add reaction' });
  }
});

app.post('/api/items/:id/favorite', async (req, res) => {
  try {
    const { id } = req.params;

    // Get current item
    const result = await pool.query('SELECT isFavorite FROM items WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const currentFav = result.rows[0].isfavorite ?? result.rows[0].isFavorite ?? false;
    const isFavorite = !currentFav;

    // Update item
    await pool.query(
      'UPDATE items SET isFavorite = $1 WHERE id = $2',
      [isFavorite, id]
    );

    // Get updated item
    const updatedResult = await pool.query('SELECT * FROM items WHERE id = $1', [id]);
    res.json(mapItemRow(updatedResult.rows[0]));
  } catch (error) {
    console.error('Error toggling favorite:', error);
    res.status(500).json({ error: 'Failed to toggle favorite' });
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Start server (only when run directly, not on Vercel serverless)
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    initializeDatabase();
  });
} else {
  initializeDatabase();
}

module.exports = app;
