const express = require('express');
const pool = require('../config/db');
const { authenticateToken } = require('../middleware/auth');
const { createNotification } = require('../utils/notifications');

const router = express.Router();

// GET /api/chat/conversations - daftar percakapan milik user yang sedang login
router.get('/conversations', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const [rows] = await pool.query(
      `
      SELECT
        c.conversation_id,
        c.context_type,
        c.context_id,
        c.owner_id,
        c.participant_id,
        c.last_message_at,
        c.created_at,
        CASE
          WHEN c.context_type = 'DONATION' THEN (SELECT dl.title FROM donation_listings dl WHERE dl.listing_id = c.context_id)
          ELSE (SELECT lr.item_name FROM lost_found_reports lr WHERE lr.report_id = c.context_id)
        END AS context_title,
        other_u.user_id AS other_user_id,
        other_u.name AS other_user_name,
        other_u.profile_photo AS other_user_photo,
        (
          SELECT cm.message_text
          FROM chat_messages cm
          WHERE cm.conversation_id = c.conversation_id
          ORDER BY cm.created_at DESC, cm.message_id DESC
          LIMIT 1
        ) AS last_message,
        (
          SELECT COUNT(*)
          FROM chat_messages cm
          WHERE cm.conversation_id = c.conversation_id
            AND cm.sender_id != ?
            AND cm.is_read = 0
        ) AS unread_count
      FROM chat_conversations c
      JOIN users other_u ON other_u.user_id = IF(c.owner_id = ?, c.participant_id, c.owner_id)
      WHERE c.owner_id = ? OR c.participant_id = ?
      ORDER BY c.last_message_at DESC, c.conversation_id DESC
      `,
      [userId, userId, userId, userId]
    );

    return res.json({
      success: true,
      data: rows,
    });
  } catch (err) {
    console.error('Get conversations error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat daftar percakapan.',
    });
  }
});

// POST /api/chat/conversations - buka atau buat percakapan privat terkait Donasi atau Lost & Found
router.post('/conversations', authenticateToken, async (req, res) => {
  try {
    const { context_type, context_id, target_user_id } = req.body;
    const currentUserId = req.user.user_id;

    if (!['DONATION', 'LOST_FOUND'].includes(context_type) || !Number(context_id)) {
      return res.status(400).json({
        success: false,
        message: 'Konteks percakapan tidak valid (harus DONATION atau LOST_FOUND).',
      });
    }

    const ctxId = Number(context_id);
    let itemOwnerId = null;

    if (context_type === 'DONATION') {
      const [rows] = await pool.query(
        'SELECT user_id FROM donation_listings WHERE listing_id = ?',
        [ctxId]
      );
      if (rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Barang donasi tidak ditemukan.' });
      }
      itemOwnerId = rows[0].user_id;
    } else {
      const [rows] = await pool.query(
        'SELECT user_id FROM lost_found_reports WHERE report_id = ?',
        [ctxId]
      );
      if (rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Laporan Lost & Found tidak ditemukan.' });
      }
      itemOwnerId = rows[0].user_id;
    }

    let ownerId = itemOwnerId;
    let participantId = currentUserId;

    if (currentUserId === itemOwnerId) {
      if (!Number(target_user_id) || Number(target_user_id) === currentUserId) {
        return res.status(400).json({
          success: false,
          message: 'Pemilik barang harus memilih pemohon/pengklaim tujuan untuk memulai chat.',
        });
      }
      participantId = Number(target_user_id);
    }

    if (ownerId === participantId) {
      return res.status(400).json({
        success: false,
        message: 'Tidak dapat membuat percakapan dengan diri sendiri.',
      });
    }

    await pool.query(
      `INSERT IGNORE INTO chat_conversations (context_type, context_id, owner_id, participant_id)
       VALUES (?, ?, ?, ?)`,
      [context_type, ctxId, ownerId, participantId]
    );

    const [convRows] = await pool.query(
      `SELECT conversation_id, context_type, context_id, owner_id, participant_id, last_message_at
       FROM chat_conversations
       WHERE context_type = ? AND context_id = ? AND owner_id = ? AND participant_id = ?`,
      [context_type, ctxId, ownerId, participantId]
    );

    return res.status(201).json({
      success: true,
      data: convRows[0],
    });
  } catch (err) {
    console.error('Create conversation error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal membuka ruang percakapan.',
    });
  }
});

// GET /api/chat/conversations/:id/messages - ambil riwayat pesan & tandai terbaca
router.get('/conversations/:id/messages', authenticateToken, async (req, res) => {
  try {
    const convId = Number(req.params.id);
    const userId = req.user.user_id;

    if (!convId) {
      return res.status(400).json({ success: false, message: 'ID percakapan tidak valid.' });
    }

    const [convRows] = await pool.query(
      `
      SELECT
        c.conversation_id,
        c.context_type,
        c.context_id,
        c.owner_id,
        c.participant_id,
        CASE
          WHEN c.context_type = 'DONATION' THEN (SELECT dl.title FROM donation_listings dl WHERE dl.listing_id = c.context_id)
          ELSE (SELECT lr.item_name FROM lost_found_reports lr WHERE lr.report_id = c.context_id)
        END AS context_title,
        other_u.user_id AS other_user_id,
        other_u.name AS other_user_name,
        other_u.profile_photo AS other_user_photo
      FROM chat_conversations c
      JOIN users other_u ON other_u.user_id = IF(c.owner_id = ?, c.participant_id, c.owner_id)
      WHERE c.conversation_id = ?
      `,
      [userId, convId]
    );

    if (convRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Percakapan tidak ditemukan.' });
    }

    const conv = convRows[0];
    if (conv.owner_id !== userId && conv.participant_id !== userId) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak. Anda bukan peserta percakapan ini.',
      });
    }

    const [readRes] = await pool.query(
      `UPDATE chat_messages
       SET is_read = 1, read_at = NOW()
       WHERE conversation_id = ? AND sender_id != ? AND is_read = 0`,
      [convId, userId]
    );

    const io = req.app.get('io');
    if (io && readRes.affectedRows > 0) {
      io.to(`conv:${convId}`).emit('chat:read', {
        conversation_id: convId,
        reader_id: userId,
      });
    }

    const [messages] = await pool.query(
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
      WHERE m.conversation_id = ?
      ORDER BY m.created_at ASC, m.message_id ASC
      `,
      [convId]
    );

    return res.json({
      success: true,
      data: {
        conversation: conv,
        messages,
      },
    });
  } catch (err) {
    console.error('Get messages error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat riwayat pesan.',
    });
  }
});

// POST /api/chat/conversations/:id/messages - simpan pesan & kirim via Socket.IO
router.post('/conversations/:id/messages', authenticateToken, async (req, res) => {
  try {
    const convId = Number(req.params.id);
    const userId = req.user.user_id;
    const text = req.body && req.body.message_text ? String(req.body.message_text).trim() : '';

    if (!convId || !text) {
      return res.status(400).json({
        success: false,
        message: 'Isi pesan tidak boleh kosong.',
      });
    }

    const [convRows] = await pool.query(
      'SELECT conversation_id, context_type, context_id, owner_id, participant_id FROM chat_conversations WHERE conversation_id = ?',
      [convId]
    );

    if (convRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Percakapan tidak ditemukan.' });
    }

    const conv = convRows[0];
    if (conv.owner_id !== userId && conv.participant_id !== userId) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak. Anda bukan peserta percakapan ini.',
      });
    }

    const [insertRes] = await pool.query(
      'INSERT INTO chat_messages (conversation_id, sender_id, message_text) VALUES (?, ?, ?)',
      [convId, userId, text]
    );

    await pool.query(
      'UPDATE chat_conversations SET last_message_at = NOW() WHERE conversation_id = ?',
      [convId]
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
    const io = req.app.get('io');
    const recipientId = conv.owner_id === userId ? conv.participant_id : conv.owner_id;

    if (io) {
      io.to(`conv:${convId}`).emit('chat:message', savedMsg);
    }

    await createNotification(pool, io, {
      userId: recipientId,
      type: 'CHAT_MESSAGE',
      title: `Pesan Baru dari ${savedMsg.sender_name}`,
      message: text.length > 80 ? `${text.slice(0, 77)}...` : text,
      linkUrl: `/chat.html?conversationId=${convId}`,
    });

    return res.status(201).json({
      success: true,
      data: savedMsg,
    });
  } catch (err) {
    console.error('Send message error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengirim pesan.',
    });
  }
});

module.exports = router;
