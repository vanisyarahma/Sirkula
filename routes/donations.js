const express = require('express');
const pool = require('../config/db');
const { authenticateToken, optionalAuth } = require('../middleware/auth');
const upload = require('../middleware/upload');

const router = express.Router();

// GET /api/donations - daftar barang donasi dengan filter search, category, location, status
router.get('/', async (req, res) => {
  try {
    const { search, category, location, status } = req.query;

    let sql = `
      SELECT
        d.listing_id,
        d.user_id,
        d.category_id,
        d.location_id,
        d.title,
        d.description,
        d.item_condition,
        d.quantity,
        d.status,
        d.created_at,
        u.name AS donor_name,
        c.category_name,
        l.address,
        l.city,
        l.district,
        (
          SELECT li.image_url
          FROM listing_images li
          WHERE li.listing_id = d.listing_id
          ORDER BY li.image_id ASC
          LIMIT 1
        ) AS image_url
      FROM donation_listings d
      JOIN users u ON d.user_id = u.user_id
      JOIN categories c ON d.category_id = c.category_id
      JOIN locations l ON d.location_id = l.location_id
      WHERE 1=1
    `;
    const params = [];

    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      sql += ` AND (d.title LIKE ? OR d.description LIKE ? OR l.address LIKE ? OR l.city LIKE ? OR l.district LIKE ?)`;
      params.push(term, term, term, term, term);
    }

    if (category && category !== 'all') {
      if (!Number.isNaN(Number(category))) {
        sql += ` AND d.category_id = ?`;
        params.push(Number(category));
      } else {
        sql += ` AND LOWER(c.category_name) LIKE ?`;
        params.push(`%${category.toLowerCase()}%`);
      }
    }

    if (location && location !== 'all') {
      const locTerm = `%${location.trim()}%`;
      sql += ` AND (l.city LIKE ? OR l.district LIKE ? OR l.address LIKE ?)`;
      params.push(locTerm, locTerm, locTerm);
    }

    if (status && status !== 'all') {
      sql += ` AND d.status = ?`;
      params.push(status.toUpperCase());
    } else if (!status) {
      sql += ` AND d.status != 'COMPLETED' AND d.quantity > 0`;
    }

    sql += ` ORDER BY d.created_at DESC`;

    const [rows] = await pool.query(sql, params);
    return res.json({
      success: true,
      data: rows,
    });
  } catch (err) {
    console.error('Get donations error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat daftar barang donasi.',
    });
  }
});

// GET /api/donations/:id - detail barang donasi lengkap dengan galeri, pemilik, dan pelacak serah terima
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const listingId = Number(req.params.id);
    if (!listingId) {
      return res.status(400).json({ success: false, message: 'ID donasi tidak valid.' });
    }

    const [rows] = await pool.query(
      `
      SELECT
        d.listing_id,
        d.user_id,
        d.category_id,
        d.location_id,
        d.title,
        d.description,
        d.item_condition,
        d.quantity,
        d.status,
        d.created_at,
        u.name AS donor_name,
        u.phone AS donor_phone,
        u.created_at AS donor_joined_at,
        c.category_name,
        l.address,
        l.city,
        l.district,
        l.latitude,
        l.longitude,
        (SELECT COUNT(*) FROM donation_listings dl WHERE dl.user_id = u.user_id) AS donor_total_posts
      FROM donation_listings d
      JOIN users u ON d.user_id = u.user_id
      JOIN categories c ON d.category_id = c.category_id
      JOIN locations l ON d.location_id = l.location_id
      WHERE d.listing_id = ?
      `,
      [listingId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Barang donasi tidak ditemukan.' });
    }

    const listing = rows[0];
    const [images] = await pool.query(
      'SELECT image_id, image_url FROM listing_images WHERE listing_id = ? ORDER BY image_id ASC',
      [listingId]
    );

    let myRequest = null;
    if (req.user) {
      const [reqRows] = await pool.query(
        `
        SELECT
          dr.request_id,
          dr.quantity_requested,
          dr.message,
          dr.request_status,
          dr.requested_at,
          h.handover_id,
          h.handover_date,
          h.handover_status,
          h.notes
        FROM donation_requests dr
        LEFT JOIN handovers h ON h.request_id = dr.request_id
        WHERE dr.listing_id = ? AND dr.requester_id = ?
        ORDER BY dr.requested_at DESC
        LIMIT 1
        `,
        [listingId, req.user.user_id]
      );
      if (reqRows.length > 0) {
        myRequest = reqRows[0];
      }
    }

    return res.json({
      success: true,
      data: {
        ...listing,
        images,
        my_request: myRequest,
      },
    });
  } catch (err) {
    console.error('Get donation detail error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat detail barang donasi.',
    });
  }
});

// POST /api/donations - buat postingan donasi baru (wajib login + upload foto)
router.post('/', authenticateToken, upload.array('images', 4), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const {
      title,
      description,
      category_id,
      item_condition,
      quantity,
      address,
      city,
      district,
    } = req.body;

    if (!title || !description || !category_id || !address) {
      return res.status(400).json({
        success: false,
        message: 'Judul, deskripsi, kategori, dan alamat lokasi wajib diisi.',
      });
    }

    const validConditions = ['BARU', 'LAYAK_PAKAI_90', 'LAYAK_PAKAI_80'];
    const safeCondition = validConditions.includes(item_condition) ? item_condition : 'LAYAK_PAKAI_90';
    const safeQty = Math.max(1, parseInt(quantity, 10) || 1);

    await conn.beginTransaction();

    const [locResult] = await conn.query(
      'INSERT INTO locations (user_id, address, city, district) VALUES (?, ?, ?, ?)',
      [
        req.user.user_id,
        String(address).trim(),
        city ? String(city).trim() : 'Bekasi',
        district ? String(district).trim() : 'Cikarang',
      ]
    );

    const [listingResult] = await conn.query(
      `INSERT INTO donation_listings
        (user_id, category_id, location_id, title, description, item_condition, quantity, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'AVAILABLE')`,
      [
        req.user.user_id,
        Number(category_id),
        locResult.insertId,
        String(title).trim(),
        String(description).trim(),
        safeCondition,
        safeQty,
      ]
    );

    const listingId = listingResult.insertId;
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        await conn.query(
          'INSERT INTO listing_images (listing_id, image_url) VALUES (?, ?)',
          [listingId, `/uploads/${file.filename}`]
        );
      }
    }

    await conn.commit();
    return res.status(201).json({
      success: true,
      message: 'Postingan donasi berhasil dipublikasikan!',
      data: { listing_id: listingId },
    });
  } catch (err) {
    await conn.rollback();
    console.error('Create donation error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal mempublikasikan donasi barang.',
    });
  } finally {
    conn.release();
  }
});

// POST /api/donations/:id/request - ajukan permintaan donasi
router.post('/:id/request', authenticateToken, async (req, res) => {
  try {
    const listingId = Number(req.params.id);
    const { quantity_requested, message } = req.body;

    if (!listingId) {
      return res.status(400).json({ success: false, message: 'ID donasi tidak valid.' });
    }

    const [listings] = await pool.query(
      'SELECT listing_id, user_id, quantity, status FROM donation_listings WHERE listing_id = ?',
      [listingId]
    );

    if (listings.length === 0) {
      return res.status(404).json({ success: false, message: 'Barang donasi tidak ditemukan.' });
    }

    const listing = listings[0];
    if (listing.user_id === req.user.user_id) {
      return res.status(400).json({
        success: false,
        message: 'Anda tidak dapat mengajukan permintaan untuk barang milik sendiri.',
      });
    }

    if (listing.status !== 'AVAILABLE' || listing.quantity < 1) {
      return res.status(400).json({
        success: false,
        message: 'Barang donasi ini sudah tidak tersedia.',
      });
    }

    const reqQty = Math.max(1, parseInt(quantity_requested, 10) || 1);
    if (reqQty > listing.quantity) {
      return res.status(400).json({
        success: false,
        message: `Jumlah permintaan melebihi stok tersedia (${listing.quantity} unit).`,
      });
    }

    const [existingReq] = await pool.query(
      `SELECT request_id FROM donation_requests
       WHERE listing_id = ? AND requester_id = ? AND request_status = 'PENDING'`,
      [listingId, req.user.user_id]
    );
    if (existingReq.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Anda sudah memiliki permintaan aktif yang menunggu persetujuan.',
      });
    }

    const [result] = await pool.query(
      `INSERT INTO donation_requests (listing_id, requester_id, quantity_requested, message, request_status)
       VALUES (?, ?, ?, ?, 'PENDING')`,
      [listingId, req.user.user_id, reqQty, message ? String(message).trim() : null]
    );

    return res.status(201).json({
      success: true,
      message: 'Permintaan donasi berhasil dikirim! Pantau persetujuan pada dashboard.',
      data: { request_id: result.insertId },
    });
  } catch (err) {
    console.error('Request donation error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengirim permintaan donasi.',
    });
  }
});

// PATCH /api/donations/requests/:requestId - setujui / tolak permintaan donasi
router.patch('/requests/:requestId', authenticateToken, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const requestId = Number(req.params.requestId);
    const { status, handover_date, notes } = req.body;

    if (!['APPROVED', 'REJECTED'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status harus APPROVED atau REJECTED.',
      });
    }

    const [rows] = await conn.query(
      `
      SELECT dr.request_id, dr.listing_id, dr.quantity_requested, dr.request_status, dl.user_id AS owner_id
      FROM donation_requests dr
      JOIN donation_listings dl ON dr.listing_id = dl.listing_id
      WHERE dr.request_id = ?
      `,
      [requestId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Permintaan tidak ditemukan.' });
    }

    const requestRow = rows[0];
    if (requestRow.owner_id !== req.user.user_id) {
      return res.status(403).json({
        success: false,
        message: 'Anda tidak memiliki izin untuk memproses permintaan ini.',
      });
    }

    await conn.beginTransaction();

    await conn.query('UPDATE donation_requests SET request_status = ? WHERE request_id = ?', [
      status,
      requestId,
    ]);

    let handoverId = null;
    if (status === 'APPROVED') {
      const [existingHandover] = await conn.query(
        'SELECT handover_id FROM handovers WHERE request_id = ?',
        [requestId]
      );
      if (existingHandover.length === 0) {
        const [handoverRes] = await conn.query(
          `INSERT INTO handovers (request_id, handover_date, handover_status, notes)
           VALUES (?, ?, 'SCHEDULED', ?)`,
          [
            requestId,
            handover_date || new Date(Date.now() + 24 * 60 * 60 * 1000),
            notes || 'Siap serah terima di lokasi pengambilan.',
          ]
        );
        handoverId = handoverRes.insertId;
      } else {
        handoverId = existingHandover[0].handover_id;
      }

      await conn.query("UPDATE donation_listings SET status = 'RESERVED' WHERE listing_id = ?", [
        requestRow.listing_id,
      ]);
    }

    await conn.commit();
    return res.json({
      success: true,
      message:
        status === 'APPROVED'
          ? 'Permintaan disetujui dan jadwal serah terima telah dibuat.'
          : 'Permintaan donasi telah ditolak.',
      data: {
        request_id: requestId,
        request_status: status,
        handover_id: handoverId,
      },
    });
  } catch (err) {
    await conn.rollback();
    console.error('Update request status error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memperbarui status permintaan.',
    });
  } finally {
    conn.release();
  }
});

// PATCH /api/donations/:id - edit postingan donasi oleh pemilik
router.patch('/:id', authenticateToken, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const listingId = Number(req.params.id);
    const { title, description, item_condition, quantity, category_id, address, district, city, status } = req.body;

    const [rows] = await conn.query(
      'SELECT listing_id, user_id, location_id FROM donation_listings WHERE listing_id = ?',
      [listingId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Barang donasi tidak ditemukan.' });
    }
    if (rows[0].user_id !== req.user.user_id) {
      return res.status(403).json({ success: false, message: 'Anda tidak memiliki izin mengubah postingan ini.' });
    }

    const validConditions = ['BARU', 'LAYAK_PAKAI_90', 'LAYAK_PAKAI_80'];
    const validStatuses = ['AVAILABLE', 'RESERVED', 'COMPLETED'];

    await conn.beginTransaction();

    await conn.query(
      `UPDATE donation_listings
       SET title = COALESCE(?, title),
           description = COALESCE(?, description),
           item_condition = COALESCE(?, item_condition),
           quantity = COALESCE(?, quantity),
           category_id = COALESCE(?, category_id),
           status = COALESCE(?, status)
       WHERE listing_id = ?`,
      [
        title ? String(title).trim() : null,
        description ? String(description).trim() : null,
        validConditions.includes(item_condition) ? item_condition : null,
        quantity !== undefined ? Math.max(0, parseInt(quantity, 10) || 0) : null,
        category_id ? Number(category_id) : null,
        validStatuses.includes(status) ? status : null,
        listingId,
      ]
    );

    if (address || district || city) {
      await conn.query(
        `UPDATE locations
         SET address = COALESCE(?, address),
             district = COALESCE(?, district),
             city = COALESCE(?, city)
         WHERE location_id = ?`,
        [
          address ? String(address).trim() : null,
          district ? String(district).trim() : null,
          city ? String(city).trim() : null,
          rows[0].location_id,
        ]
      );
    }

    await conn.commit();
    return res.json({ success: true, message: 'Postingan donasi berhasil diperbarui!' });
  } catch (err) {
    await conn.rollback();
    console.error('Update donation error:', err);
    return res.status(500).json({ success: false, message: 'Gagal memperbarui postingan donasi.' });
  } finally {
    conn.release();
  }
});

// PATCH /api/donations/handovers/:handoverId/complete - konfirmasi serah terima selesai
router.patch('/handovers/:handoverId/complete', authenticateToken, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const handoverId = Number(req.params.handoverId);

    const [rows] = await conn.query(
      `
      SELECT h.handover_id, h.request_id, dr.listing_id, dr.requester_id, dr.quantity_requested,
             dl.user_id AS owner_id, dl.quantity AS current_quantity
      FROM handovers h
      JOIN donation_requests dr ON h.request_id = dr.request_id
      JOIN donation_listings dl ON dr.listing_id = dl.listing_id
      WHERE h.handover_id = ?
      `,
      [handoverId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Data serah terima tidak ditemukan.' });
    }

    const row = rows[0];
    if (row.owner_id !== req.user.user_id && row.requester_id !== req.user.user_id) {
      return res.status(403).json({
        success: false,
        message: 'Anda tidak memiliki izin untuk menyelesaikan serah terima ini.',
      });
    }

    const remainingQty = Math.max(0, Number(row.current_quantity) - Number(row.quantity_requested || 1));
    const nextStatus = remainingQty <= 0 ? 'COMPLETED' : 'AVAILABLE';

    await conn.beginTransaction();

    await conn.query(
      `UPDATE handovers SET handover_status = 'COMPLETED', handover_date = NOW() WHERE handover_id = ?`,
      [handoverId]
    );

    await conn.query(
      `UPDATE donation_listings SET quantity = ?, status = ? WHERE listing_id = ?`,
      [remainingQty, nextStatus, row.listing_id]
    );

    await conn.commit();
    return res.json({
      success: true,
      message: remainingQty <= 0
        ? 'Serah terima selesai! Stok barang habis dan ditandai selesai.'
        : `Serah terima selesai! Sisa stok barang kini ${remainingQty} unit.`,
    });
  } catch (err) {
    await conn.rollback();
    console.error('Complete handover error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengonfirmasi serah terima barang.',
    });
  } finally {
    conn.release();
  }
});

module.exports = router;
