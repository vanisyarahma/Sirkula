const pool = require('../config/db');

/**
 * Simpan notifikasi ke MySQL terlebih dahulu, lalu kirim secara real-time via Socket.IO
 * ke room pribadi pengguna (`user:<userId>`).
 */
async function createNotification(dbConn, io, { userId, type, title, message, linkUrl = null }) {
  const executor = dbConn || pool;
  const [result] = await executor.query(
    `INSERT INTO notifications (user_id, type, title, message, link_url, is_read)
     VALUES (?, ?, ?, ?, ?, 0)`,
    [userId, type, title, message, linkUrl]
  );

  const notification = {
    notification_id: result.insertId,
    user_id: userId,
    type,
    title,
    message,
    link_url: linkUrl,
    is_read: 0,
    created_at: new Date().toISOString(),
  };

  if (io) {
    io.to(`user:${userId}`).emit('notification:new', notification);
  }

  return notification;
}

module.exports = { createNotification };
