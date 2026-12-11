const express = require('express');
const pool = require('../config/db');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

// GET /api/notifications - daftar notifikasi user & jumlah belum dibaca
router.get('/', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const [rows] = await pool.query(
      `SELECT notification_id, user_id, type, title, message, link_url, is_read, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 30`,
      [userId]
    );

    const [countRows] = await pool.query(
      'SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND is_read = 0',
      [userId]
    );

    return res.json({
      success: true,
      data: rows,
      unread_count: countRows[0].unread_count || 0,
    });
  } catch (err) {
    console.error('Get notifications error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat notifikasi.',
    });
  }
});

// PATCH /api/notifications/read-all - tandai semua notifikasi sudah dibaca
router.patch('/read-all', authenticateToken, async (req, res) => {
  try {
    await pool.query('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [
      req.user.user_id,
    ]);
    return res.json({
      success: true,
      message: 'Semua notifikasi ditandai sudah dibaca.',
    });
  } catch (err) {
    console.error('Read all notifications error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memperbarui status notifikasi.',
    });
  }
});

// PATCH /api/notifications/:id/read - tandai satu notifikasi sudah dibaca
router.patch('/:id/read', authenticateToken, async (req, res) => {
  try {
    const notifId = Number(req.params.id);
    if (!notifId) {
      return res.status(400).json({ success: false, message: 'ID notifikasi tidak valid.' });
    }

    const [result] = await pool.query(
      'UPDATE notifications SET is_read = 1 WHERE notification_id = ? AND user_id = ?',
      [notifId, req.user.user_id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Notifikasi tidak ditemukan.' });
    }

    return res.json({ success: true, message: 'Notifikasi ditandai sudah dibaca.' });
  } catch (err) {
    console.error('Read notification error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal menandai notifikasi.',
    });
  }
});

module.exports = router;
