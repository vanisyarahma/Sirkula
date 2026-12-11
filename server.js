const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
require('dotenv').config();

const pool = require('./config/db');
const { JWT_SECRET } = require('./middleware/auth');
const { createNotification } = require('./utils/notifications');
const authRoutes = require('./routes/auth');
const donationRoutes = require('./routes/donations');
const lostFoundRoutes = require('./routes/lostfound');
const dashboardRoutes = require('./routes/dashboard');
const notificationRoutes = require('./routes/notifications');
const chatRoutes = require('./routes/chat');
const { ensureProfileColumns } = require('./migrations/run_migrations');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
  },
});

app.set('io', io);
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static frontend & uploaded images
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'public', 'uploads')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/donations', donationRoutes);
app.use('/api/lost-found', lostFoundRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/chat', chatRoutes);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ success: true, status: 'ok', service: 'Sirkula API' });
});

// Multer & global error handler
app.use((err, _req, res, _next) => {
  if (err && err.name === 'MulterError') {
    return res.status(400).json({
      success: false,
      message:
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Ukuran foto melebihi batas maksimal yang diizinkan.'
          : 'Gagal mengunggah file gambar.',
    });
  }
  if (err) {
    return res.status(400).json({
      success: false,
      message: err.message || 'Terjadi kesalahan pada permintaan.',
    });
  }
  return res.status(500).json({ success: false, message: 'Internal Server Error' });
});

// Socket.IO JWT Authentication Middleware (opsional untuk tamu feed publik, wajib untuk aksi privat)
io.use((socket, next) => {
  try {
    const authToken = socket.handshake.auth && socket.handshake.auth.token;
    const headerAuth = socket.handshake.headers && socket.handshake.headers.authorization;
    const rawToken =
      authToken ||
      (headerAuth && headerAuth.startsWith('Bearer ') ? headerAuth.slice(7).trim() : null);

    if (!rawToken) {
      socket.user = null;
      return next();
    }

    const decoded = jwt.verify(rawToken, JWT_SECRET);
    socket.user = decoded;
    return next();
  } catch (err) {
    return next(new Error('Autentikasi Socket.IO gagal: token tidak valid.'));
  }
});

async function getAuthorizedConversation(conversationId, userId) {
  const convId = Number(conversationId);
  if (!convId) return null;
  const [rows] = await pool.query(
    'SELECT conversation_id, context_type, context_id, owner_id, participant_id FROM chat_conversations WHERE conversation_id = ?',
    [convId]
  );
  if (rows.length === 0) return null;
  const conv = rows[0];
  if (conv.owner_id !== userId && conv.participant_id !== userId) {
    return 'FORBIDDEN';
  }
  return conv;
}

io.on('connection', (socket) => {
  const userId = socket.user ? socket.user.user_id : null;
  if (userId) {
    socket.join(`user:${userId}`);
  }

  // Public feed & post detail rooms for real-time post synchronization
  socket.on('feed:join', () => {
    socket.join('feed');
  });

  socket.on('feed:leave', () => {
    socket.leave('feed');
  });

  socket.on('post:join', (payload = {}) => {
    const type = payload.context_type;
    const id = Number(payload.context_id);
    if (['DONATION', 'LOST_FOUND'].includes(type) && id > 0) {
      socket.join(`post:${type}:${id}`);
    }
  });

  socket.on('post:leave', (payload = {}) => {
    const type = payload.context_type;
    const id = Number(payload.context_id);
    if (['DONATION', 'LOST_FOUND'].includes(type) && id > 0) {
      socket.leave(`post:${type}:${id}`);
    }
  });

  if (!userId) {
    return;
  }

  socket.on('chat:join', async (payload = {}, ack) => {
    try {
      const conv = await getAuthorizedConversation(payload.conversation_id, userId);
      if (!conv) {
        const msg = 'Percakapan tidak ditemukan.';
        socket.emit('chat:error', { message: msg });
        if (typeof ack === 'function') ack({ success: false, message: msg });
        return;
      }
      if (conv === 'FORBIDDEN') {
        const msg = 'Akses ditolak. Anda bukan peserta percakapan ini.';
        socket.emit('chat:error', { message: msg });
        if (typeof ack === 'function') ack({ success: false, message: msg });
        return;
      }

      const roomName = `conv:${conv.conversation_id}`;
      socket.join(roomName);

      const [readRes] = await pool.query(
        `UPDATE chat_messages SET is_read = 1, read_at = NOW()
         WHERE conversation_id = ? AND sender_id != ? AND is_read = 0`,
        [conv.conversation_id, userId]
      );

      if (readRes.affectedRows > 0) {
        io.to(roomName).emit('chat:read', {
          conversation_id: conv.conversation_id,
          reader_id: userId,
        });
      }

      if (typeof ack === 'function') ack({ success: true, conversation_id: conv.conversation_id });
    } catch (err) {
      console.error('Socket chat:join error:', err);
      socket.emit('chat:error', { message: 'Gagal bergabung ke ruang percakapan.' });
      if (typeof ack === 'function') ack({ success: false, message: 'Gagal bergabung.' });
    }
  });

  socket.on('chat:leave', (payload = {}) => {
    const convId = Number(payload.conversation_id);
    if (convId) {
      socket.leave(`conv:${convId}`);
    }
  });

  socket.on('chat:typing', async (payload = {}) => {
    try {
      const conv = await getAuthorizedConversation(payload.conversation_id, userId);
      if (!conv || conv === 'FORBIDDEN') return;
      socket.to(`conv:${conv.conversation_id}`).emit('chat:typing', {
        conversation_id: conv.conversation_id,
        user_id: userId,
        name: socket.user.name,
        is_typing: Boolean(payload.is_typing),
      });
    } catch (_) {
      // ignore transient typing errors
    }
  });

  socket.on('chat:mark_read', async (payload = {}) => {
    try {
      const conv = await getAuthorizedConversation(payload.conversation_id, userId);
      if (!conv || conv === 'FORBIDDEN') return;
      const [res] = await pool.query(
        `UPDATE chat_messages SET is_read = 1, read_at = NOW()
         WHERE conversation_id = ? AND sender_id != ? AND is_read = 0`,
        [conv.conversation_id, userId]
      );
      if (res.affectedRows > 0) {
        io.to(`conv:${conv.conversation_id}`).emit('chat:read', {
          conversation_id: conv.conversation_id,
          reader_id: userId,
        });
      }
    } catch (err) {
      console.error('Socket chat:mark_read error:', err);
    }
  });

  socket.on('chat:send', async (payload = {}, ack) => {
    try {
      const text = payload.message_text ? String(payload.message_text).trim() : '';
      if (!text) {
        const msg = 'Pesan tidak boleh kosong.';
        socket.emit('chat:error', { message: msg });
        if (typeof ack === 'function') ack({ success: false, message: msg });
        return;
      }

      const conv = await getAuthorizedConversation(payload.conversation_id, userId);
      if (!conv) {
        const msg = 'Percakapan tidak ditemukan.';
        socket.emit('chat:error', { message: msg });
        if (typeof ack === 'function') ack({ success: false, message: msg });
        return;
      }
      if (conv === 'FORBIDDEN') {
        const msg = 'Akses ditolak. Anda bukan peserta percakapan ini.';
        socket.emit('chat:error', { message: msg });
        if (typeof ack === 'function') ack({ success: false, message: msg });
        return;
      }

      // Simpan ke MySQL terlebih dahulu sebelum broadcast ke room Socket.IO
      const [insertRes] = await pool.query(
        'INSERT INTO chat_messages (conversation_id, sender_id, message_text) VALUES (?, ?, ?)',
        [conv.conversation_id, userId, text]
      );

      await pool.query(
        'UPDATE chat_conversations SET last_message_at = NOW() WHERE conversation_id = ?',
        [conv.conversation_id]
      );

      const [msgRows] = await pool.query(
        `
        SELECT
          m.message_id,
          m.conversation_id,
          m.sender_id,
          u.name AS sender_name,
          u.profile_photo AS sender_photo,
          m.message_text,
          m.is_read,
          m.read_at,
          m.created_at
        FROM chat_messages m
        JOIN users u ON m.sender_id = u.user_id
        WHERE m.message_id = ?
        `,
        [insertRes.insertId]
      );

      const savedMsg = msgRows[0];
      const recipientId = conv.owner_id === userId ? conv.participant_id : conv.owner_id;

      io.to(`conv:${conv.conversation_id}`).emit('chat:message', savedMsg);
      io.to(`user:${recipientId}`).emit('chat:conversation_updated', {
        conversation_id: conv.conversation_id,
        message: savedMsg,
      });

      await createNotification(pool, io, {
        userId: recipientId,
        type: 'CHAT_MESSAGE',
        title: `Pesan Baru dari ${savedMsg.sender_name}`,
        message: text.length > 80 ? `${text.slice(0, 77)}...` : text,
        linkUrl: `/chat.html?conversationId=${conv.conversation_id}`,
      });

      if (typeof ack === 'function') ack({ success: true, data: savedMsg });
    } catch (err) {
      console.error('Socket chat:send error:', err);
      const msg = 'Gagal mengirim pesan.';
      socket.emit('chat:error', { message: msg });
      if (typeof ack === 'function') ack({ success: false, message: msg });
    }
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Sirkula server berjalan di http://localhost:${PORT}`);
    ensureProfileColumns().catch((err) => {
      console.warn('Auto-migration skipped:', err.message);
    });
  });
}

module.exports = { app, server, io };
