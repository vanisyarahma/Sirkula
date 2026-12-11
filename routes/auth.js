const fs = require('fs');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { authenticateToken, JWT_SECRET } = require('../middleware/auth');
const {
  profilePhotoUpload,
  verifyImageMagicBytes,
  deleteOldProfilePhoto,
} = require('../middleware/upload');

const router = express.Router();

const USER_PUBLIC_FIELDS =
  'user_id, name, email, phone, address, profile_photo, role, created_at, updated_at';

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Nama, email, dan kata sandi wajib diisi.',
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Kata sandi minimal 6 karakter.',
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const [existing] = await pool.query('SELECT user_id FROM users WHERE email = ?', [cleanEmail]);
    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Email sudah terdaftar. Silakan masuk menggunakan akun Anda.',
      });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);
    const [result] = await pool.query(
      'INSERT INTO users (name, email, password, phone, role) VALUES (?, ?, ?, ?, ?)',
      [String(name).trim(), cleanEmail, hashedPassword, phone ? String(phone).trim() : null, 'USER']
    );

    const [createdRows] = await pool.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE user_id = ?`,
      [result.insertId]
    );
    const user = createdRows[0];

    const token = jwt.sign(
      { user_id: user.user_id, name: user.name, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    return res.status(201).json({
      success: true,
      message: 'Registrasi berhasil!',
      token,
      user,
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server saat registrasi.',
    });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email dan kata sandi wajib diisi.',
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const [rows] = await pool.query(
      `SELECT ${USER_PUBLIC_FIELDS}, password FROM users WHERE email = ?`,
      [cleanEmail]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Email atau kata sandi salah.',
      });
    }

    const userRow = rows[0];
    const isMatch = await bcrypt.compare(String(password), userRow.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Email atau kata sandi salah.',
      });
    }

    const user = {
      user_id: userRow.user_id,
      name: userRow.name,
      email: userRow.email,
      phone: userRow.phone,
      address: userRow.address,
      profile_photo: userRow.profile_photo,
      role: userRow.role,
      created_at: userRow.created_at,
      updated_at: userRow.updated_at,
    };

    const token = jwt.sign(
      { user_id: user.user_id, name: user.name, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    return res.json({
      success: true,
      message: 'Login berhasil!',
      token,
      user,
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server saat login.',
    });
  }
});

// GET /api/auth/me
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE user_id = ?`,
      [req.user.user_id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Pengguna tidak ditemukan.',
      });
    }

    return res.json({
      success: true,
      user: rows[0],
    });
  } catch (err) {
    console.error('Get me error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat profil pengguna.',
    });
  }
});

// Shared handler for PUT & PATCH /api/auth/profile
async function handleUpdateProfile(req, res) {
  try {
    const { name, phone, address, password } = req.body;

    if (!name || String(name).trim().length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Nama lengkap wajib diisi (minimal 2 karakter).',
      });
    }

    const cleanName = String(name).trim();
    if (cleanName.length > 120) {
      return res.status(400).json({
        success: false,
        message: 'Nama lengkap maksimal 120 karakter.',
      });
    }

    const cleanPhone = phone && String(phone).trim() ? String(phone).trim() : null;
    if (cleanPhone && cleanPhone.length > 30) {
      return res.status(400).json({
        success: false,
        message: 'Nomor telepon maksimal 30 karakter.',
      });
    }

    const cleanAddress = address && String(address).trim() ? String(address).trim() : null;
    if (cleanAddress && cleanAddress.length > 255) {
      return res.status(400).json({
        success: false,
        message: 'Alamat maksimal 255 karakter.',
      });
    }

    if (password && String(password).length > 0) {
      if (String(password).length < 6) {
        return res.status(400).json({
          success: false,
          message: 'Kata sandi baru minimal 6 karakter.',
        });
      }
      const hashed = await bcrypt.hash(String(password), 10);
      await pool.query(
        'UPDATE users SET name = ?, phone = ?, address = ?, password = ? WHERE user_id = ?',
        [cleanName, cleanPhone, cleanAddress, hashed, req.user.user_id]
      );
    } else {
      await pool.query(
        'UPDATE users SET name = ?, phone = ?, address = ? WHERE user_id = ?',
        [cleanName, cleanPhone, cleanAddress, req.user.user_id]
      );
    }

    const [rows] = await pool.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE user_id = ?`,
      [req.user.user_id]
    );

    return res.json({
      success: true,
      message: 'Profil berhasil diperbarui!',
      user: rows[0],
    });
  } catch (err) {
    console.error('Update profile error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memperbarui profil.',
    });
  }
}

router.put('/profile', authenticateToken, handleUpdateProfile);
router.patch('/profile', authenticateToken, handleUpdateProfile);

// POST /api/auth/profile/photo - unggah & ganti foto profil
router.post('/profile/photo', authenticateToken, (req, res) => {
  profilePhotoUpload.single('photo')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg =
        uploadErr.code === 'LIMIT_FILE_SIZE'
          ? 'Ukuran foto profil melebihi batas maksimal 2 MB.'
          : uploadErr.message || 'Gagal mengunggah foto profil.';
      return res.status(400).json({ success: false, message: msg });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Pilih file foto (JPG, JPEG, PNG, atau WEBP) terlebih dahulu.',
      });
    }

    // Validasi magic bytes agar tidak hanya percaya MIME type client
    if (!verifyImageMagicBytes(req.file.path)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({
        success: false,
        message: 'File tidak valid atau bukan gambar JPG/PNG/WEBP asli.',
      });
    }

    try {
      const [currentRows] = await pool.query(
        'SELECT profile_photo FROM users WHERE user_id = ?',
        [req.user.user_id]
      );

      if (currentRows.length === 0) {
        fs.unlink(req.file.path, () => {});
        return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });
      }

      const oldPhotoUrl = currentRows[0].profile_photo;
      const newPhotoUrl = `/uploads/profiles/${req.file.filename}`;

      await pool.query('UPDATE users SET profile_photo = ? WHERE user_id = ?', [
        newPhotoUrl,
        req.user.user_id,
      ]);

      // Hapus file foto lama HANYA setelah foto baru berhasil tersimpan di database
      if (oldPhotoUrl && oldPhotoUrl !== newPhotoUrl) {
        deleteOldProfilePhoto(oldPhotoUrl);
      }

      const [updatedRows] = await pool.query(
        `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE user_id = ?`,
        [req.user.user_id]
      );

      return res.json({
        success: true,
        message: 'Foto profil berhasil diperbarui!',
        profile_photo: newPhotoUrl,
        user: updatedRows[0],
      });
    } catch (err) {
      fs.unlink(req.file.path, () => {});
      console.error('Upload profile photo error:', err);
      return res.status(500).json({
        success: false,
        message: 'Gagal menyimpan foto profil ke database.',
      });
    }
  });
});

// DELETE /api/auth/profile/photo - hapus foto profil & kembali ke avatar default
router.delete('/profile/photo', authenticateToken, async (req, res) => {
  try {
    const [currentRows] = await pool.query(
      'SELECT profile_photo FROM users WHERE user_id = ?',
      [req.user.user_id]
    );

    if (currentRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });
    }

    const oldPhotoUrl = currentRows[0].profile_photo;

    await pool.query('UPDATE users SET profile_photo = NULL WHERE user_id = ?', [
      req.user.user_id,
    ]);

    if (oldPhotoUrl) {
      deleteOldProfilePhoto(oldPhotoUrl);
    }

    const [updatedRows] = await pool.query(
      `SELECT ${USER_PUBLIC_FIELDS} FROM users WHERE user_id = ?`,
      [req.user.user_id]
    );

    return res.json({
      success: true,
      message: 'Foto profil berhasil dihapus. Kembali ke avatar default.',
      profile_photo: null,
      user: updatedRows[0],
    });
  } catch (err) {
    console.error('Delete profile photo error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal menghapus foto profil.',
    });
  }
});

module.exports = router;
