/**
 * Safe idempotent migration runner for Sirkula:
 * 1. Adds profile columns (address, profile_photo, updated_at) to `users`.
 * 2. Creates `notifications`, `chat_conversations`, and `chat_messages` tables if absent.
 * Run with: node migrations/run_migrations.js
 */
const pool = require('../config/db');

async function ensureProfileColumns() {
  const dbName = process.env.DB_NAME || 'sirkula_db';
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users'`,
    [dbName]
  );

  const existing = new Set(cols.map((c) => c.COLUMN_NAME));
  const statements = [];

  if (!existing.has('address')) {
    statements.push('ALTER TABLE users ADD COLUMN address VARCHAR(255) NULL AFTER phone');
  }
  if (!existing.has('profile_photo')) {
    statements.push('ALTER TABLE users ADD COLUMN profile_photo VARCHAR(500) NULL AFTER address');
  }
  if (!existing.has('updated_at')) {
    statements.push(
      'ALTER TABLE users ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at'
    );
  }

  for (const sql of statements) {
    await pool.query(sql);
    console.log('Applied migration:', sql);
  }

  const [liCols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'listing_images'`,
    [dbName]
  );
  if (!new Set(liCols.map((c) => c.COLUMN_NAME)).has('display_order')) {
    await pool.query('ALTER TABLE listing_images ADD COLUMN display_order INT NOT NULL DEFAULT 0 AFTER image_url');
    console.log('Applied migration: listing_images.display_order');
  }

  const [lfiCols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'lost_found_images'`,
    [dbName]
  );
  if (!new Set(lfiCols.map((c) => c.COLUMN_NAME)).has('display_order')) {
    await pool.query('ALTER TABLE lost_found_images ADD COLUMN display_order INT NOT NULL DEFAULT 0 AFTER image_url');
    console.log('Applied migration: lost_found_images.display_order');
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      notification_id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      type VARCHAR(50) NOT NULL,
      title VARCHAR(160) NOT NULL,
      message TEXT NOT NULL,
      link_url VARCHAR(255) NULL,
      is_read TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
      INDEX idx_notifications_user_read (user_id, is_read, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_conversations (
      conversation_id INT AUTO_INCREMENT PRIMARY KEY,
      context_type ENUM('DONATION', 'LOST_FOUND') NOT NULL,
      context_id INT NOT NULL,
      owner_id INT NOT NULL,
      participant_id INT NOT NULL,
      last_message_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_chat_owner FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE,
      CONSTRAINT fk_chat_participant FOREIGN KEY (participant_id) REFERENCES users(user_id) ON DELETE CASCADE,
      UNIQUE KEY uq_chat_context_pair (context_type, context_id, owner_id, participant_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      message_id INT AUTO_INCREMENT PRIMARY KEY,
      conversation_id INT NOT NULL,
      sender_id INT NOT NULL,
      message_text TEXT NOT NULL,
      is_read TINYINT(1) NOT NULL DEFAULT 0,
      read_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_chat_msg_conv FOREIGN KEY (conversation_id) REFERENCES chat_conversations(conversation_id) ON DELETE CASCADE,
      CONSTRAINT fk_chat_msg_sender FOREIGN KEY (sender_id) REFERENCES users(user_id) ON DELETE CASCADE,
      INDEX idx_chat_msg_conv_created (conversation_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

if (require.main === module) {
  ensureProfileColumns()
    .then(() => {
      console.log('All migrations completed successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err.message);
      process.exit(1);
    });
}

module.exports = { ensureProfileColumns };
