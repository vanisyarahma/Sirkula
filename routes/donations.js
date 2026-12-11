const fs = require('fs');
const express = require('express');
const pool = require('../config/db');
const { authenticateToken, optionalAuth } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { createNotification } = require('../utils/notifications');

const { verifyImageMagicBytes, deleteUploadedFile } = upload;
const router = express.Router();

async function fetchPublicDonationCard(listingId) {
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
      c.category_name,
      l.address,
      l.city,
      l.district,
      (
        SELECT li.image_url
        FROM listing_images li
        WHERE li.listing_id = d.listing_id
        ORDER BY li.display_order ASC, li.image_id ASC
        LIMIT 1
      ) AS image_url
    FROM donation_listings d
    JOIN users u ON d.user_id = u.user_id
    JOIN categories c ON d.category_id = c.category_id
    JOIN locations l ON d.location_id = l.location_id
    WHERE d.listing_id = ?
    `,
    [listingId]
  );
  return rows[0] || null;
}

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
          ORDER BY li.display_order ASC, li.image_id ASC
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
      'SELECT image_id, image_url, display_order FROM listing_images WHERE listing_id = ? ORDER BY display_order ASC, image_id ASC',
      [listingId]
    );

    let myRequest = null;
    let activeRequests = [];
    if (req.user) {
      if (Number(req.user.user_id) === Number(listing.user_id)) {
        const [ownerReqRows] = await pool.query(
          `
          SELECT
            dr.request_id,
            dr.listing_id,
            dr.requester_id,
            dr.quantity_requested,
            dr.message,
            dr.request_status,
            dr.requested_at,
            u.name AS requester_name,
            u.phone AS requester_phone,
            u.profile_photo AS requester_photo,
            h.handover_id,
            h.handover_date,
            h.handover_status,
            h.notes
          FROM donation_requests dr
          JOIN users u ON dr.requester_id = u.user_id
          LEFT JOIN handovers h ON h.request_id = dr.request_id
          WHERE dr.listing_id = ?
            AND (dr.request_status = 'PENDING' OR (dr.request_status = 'APPROVED' AND (h.handover_status IS NULL OR h.handover_status != 'COMPLETED')))
          ORDER BY dr.requested_at ASC
          `,
          [listingId]
        );
        activeRequests = ownerReqRows;
      } else {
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
    }

    return res.json({
      success: true,
      data: {
        ...listing,
        images,
        my_request: myRequest,
        active_requests: activeRequests,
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
      for (let i = 0; i < req.files.length; i += 1) {
        const file = req.files[i];
        await conn.query(
          'INSERT INTO listing_images (listing_id, image_url, display_order) VALUES (?, ?, ?)',
          [listingId, `/uploads/${file.filename}`, i]
        );
      }
    }

    await conn.commit();

    const io = req.app.get('io');
    if (io) {
      const card = await fetchPublicDonationCard(listingId);
      if (card) {
        io.to('feed').emit('post:created', { context_type: 'DONATION', post: card });
      }
    }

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

// POST /api/donations/:id/request - ajukan permintaan donasi (First Come, First Served dengan row locking)
router.post('/:id/request', authenticateToken, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const listingId = Number(req.params.id);
    const { quantity_requested, message } = req.body;

    if (!listingId) {
      return res.status(400).json({ success: false, message: 'ID donasi tidak valid.' });
    }

    await conn.beginTransaction();

    const [listings] = await conn.query(
      'SELECT listing_id, user_id, title, quantity, status FROM donation_listings WHERE listing_id = ? FOR UPDATE',
      [listingId]
    );

    if (listings.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: 'Barang donasi tidak ditemukan.' });
    }

    const listing = listings[0];
    if (listing.user_id === req.user.user_id) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        message: 'Anda tidak dapat mengajukan permintaan untuk barang milik sendiri.',
      });
    }

    const [existingSelf] = await conn.query(
      `SELECT dr.request_id
       FROM donation_requests dr
       LEFT JOIN handovers h ON h.request_id = dr.request_id
       WHERE dr.listing_id = ? AND dr.requester_id = ?
         AND (dr.request_status = 'PENDING' OR (dr.request_status = 'APPROVED' AND (h.handover_status IS NULL OR h.handover_status != 'COMPLETED')))
       FOR UPDATE`,
      [listingId, req.user.user_id]
    );
    if (existingSelf.length > 0) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message: 'Anda sudah memiliki permintaan aktif pada barang ini.',
      });
    }

    if (listing.status !== 'AVAILABLE' || listing.quantity < 1) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message:
          listing.status === 'RESERVED'
            ? 'Barang sedang direservasi oleh pemohon lain.'
            : 'Barang donasi ini sudah tidak tersedia.',
      });
    }

    const reqQty = Math.max(1, parseInt(quantity_requested, 10) || 1);
    const [reservedRows] = await conn.query(
      `SELECT COALESCE(SUM(dr.quantity_requested), 0) AS reserved_qty
       FROM donation_requests dr
       LEFT JOIN handovers h ON h.request_id = dr.request_id
       WHERE dr.listing_id = ?
         AND (dr.request_status = 'PENDING' OR (dr.request_status = 'APPROVED' AND (h.handover_status IS NULL OR h.handover_status != 'COMPLETED')))
       FOR UPDATE`,
      [listingId]
    );

    const reservedQty = Number(reservedRows[0].reserved_qty || 0);
    const availableQty = Math.max(0, Number(listing.quantity) - reservedQty);

    if (availableQty < reqQty) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message:
          availableQty === 0
            ? 'Barang sedang direservasi oleh pemohon lain.'
            : `Jumlah permintaan melebihi sisa stok tersedia (${availableQty} unit).`,
      });
    }

    const [result] = await conn.query(
      `INSERT INTO donation_requests (listing_id, requester_id, quantity_requested, message, request_status)
       VALUES (?, ?, ?, ?, 'PENDING')`,
      [listingId, req.user.user_id, reqQty, message ? String(message).trim() : null]
    );

    if (availableQty - reqQty <= 0) {
      await conn.query("UPDATE donation_listings SET status = 'RESERVED' WHERE listing_id = ?", [
        listingId,
      ]);
    }

    await createNotification(conn, req.app.get('io'), {
      userId: listing.user_id,
      type: 'DONATION_REQUEST',
      title: 'Permintaan Donasi Baru',
      message: `${req.user.name} mengajukan permintaan ${reqQty} unit untuk "${listing.title}".`,
      linkUrl: `/detail-donation.html?id=${listingId}`,
    });

    await conn.commit();

    const io = req.app.get('io');
    if (io) {
      const nextStatus = availableQty - reqQty <= 0 ? 'RESERVED' : 'AVAILABLE';
      io.to('feed').to(`post:DONATION:${listingId}`).emit('post:status_updated', {
        context_type: 'DONATION',
        post_id: listingId,
        status: nextStatus,
        quantity: listing.quantity,
      });
      io.to(`user:${listing.user_id}`).emit('donation:request_created', {
        listing_id: listingId,
        request_id: result.insertId,
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Permintaan donasi berhasil dikirim dan barang direservasi untuk Anda!',
      data: { request_id: result.insertId },
    });
  } catch (err) {
    await conn.rollback();
    console.error('Request donation error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengirim permintaan donasi.',
    });
  } finally {
    conn.release();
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

    await conn.beginTransaction();

    const [rows] = await conn.query(
      `
      SELECT dr.request_id, dr.listing_id, dr.requester_id, dr.quantity_requested, dr.request_status,
             dl.user_id AS owner_id, dl.title AS listing_title, dl.status AS listing_status, dl.quantity AS listing_quantity
      FROM donation_requests dr
      JOIN donation_listings dl ON dr.listing_id = dl.listing_id
      WHERE dr.request_id = ?
      FOR UPDATE
      `,
      [requestId]
    );

    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: 'Permintaan tidak ditemukan.' });
    }

    const requestRow = rows[0];
    if (requestRow.owner_id !== req.user.user_id) {
      await conn.rollback();
      return res.status(403).json({
        success: false,
        message: 'Anda tidak memiliki izin untuk memproses permintaan ini.',
      });
    }

    if (requestRow.request_status !== 'PENDING') {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message: 'Permintaan ini sudah diproses sebelumnya.',
      });
    }

    let handoverId = null;

    if (status === 'APPROVED') {
      if (requestRow.listing_status === 'COMPLETED' || requestRow.listing_quantity < requestRow.quantity_requested) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message: 'Barang sudah selesai atau stok tidak mencukupi.',
        });
      }

      await conn.query('UPDATE donation_requests SET request_status = ? WHERE request_id = ?', [
        'APPROVED',
        requestId,
      ]);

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

      const [activeRows] = await conn.query(
        `SELECT COALESCE(SUM(dr.quantity_requested), 0) AS active_qty
         FROM donation_requests dr
         LEFT JOIN handovers h ON h.request_id = dr.request_id
         WHERE dr.listing_id = ?
           AND (dr.request_status = 'PENDING' OR (dr.request_status = 'APPROVED' AND (h.handover_status IS NULL OR h.handover_status != 'COMPLETED')))`,
        [requestRow.listing_id]
      );
      const nextStatus = Number(activeRows[0].active_qty || 0) >= Number(requestRow.listing_quantity) ? 'RESERVED' : 'AVAILABLE';
      await conn.query('UPDATE donation_listings SET status = ? WHERE listing_id = ?', [
        nextStatus,
        requestRow.listing_id,
      ]);
    } else {
      await conn.query('UPDATE donation_requests SET request_status = ? WHERE request_id = ?', [
        'REJECTED',
        requestId,
      ]);

      if (requestRow.listing_status !== 'COMPLETED' && requestRow.listing_quantity > 0) {
        const [activeRows] = await conn.query(
          `SELECT COALESCE(SUM(dr.quantity_requested), 0) AS active_qty
           FROM donation_requests dr
           LEFT JOIN handovers h ON h.request_id = dr.request_id
           WHERE dr.listing_id = ?
             AND (dr.request_status = 'PENDING' OR (dr.request_status = 'APPROVED' AND (h.handover_status IS NULL OR h.handover_status != 'COMPLETED')))`,
          [requestRow.listing_id]
        );
        if (Number(activeRows[0].active_qty || 0) < Number(requestRow.listing_quantity)) {
          await conn.query("UPDATE donation_listings SET status = 'AVAILABLE' WHERE listing_id = ?", [
            requestRow.listing_id,
          ]);
        }
      }
    }

    await createNotification(conn, req.app.get('io'), {
      userId: requestRow.requester_id,
      type: status === 'APPROVED' ? 'DONATION_APPROVED' : 'DONATION_REJECTED',
      title: status === 'APPROVED' ? 'Permintaan Donasi Disetujui' : 'Permintaan Donasi Ditolak',
      message:
        status === 'APPROVED'
          ? `Permintaan Anda untuk "${requestRow.listing_title}" telah disetujui dan siap serah terima.`
          : `Permintaan Anda untuk "${requestRow.listing_title}" ditolak oleh pemilik.`,
      linkUrl: `/detail-donation.html?id=${requestRow.listing_id}`,
    });

    await conn.commit();

    const io = req.app.get('io');
    if (io) {
      const updatedCard = await fetchPublicDonationCard(requestRow.listing_id);
      if (updatedCard) {
        io.to('feed').to(`post:DONATION:${requestRow.listing_id}`).emit('post:status_updated', {
          context_type: 'DONATION',
          post_id: requestRow.listing_id,
          status: updatedCard.status,
          quantity: updatedCard.quantity,
        });
      }
      io.to(`user:${requestRow.requester_id}`).to(`user:${requestRow.owner_id}`).emit('donation:request_updated', {
        listing_id: requestRow.listing_id,
        request_id: requestId,
        request_status: status,
        handover_id: handoverId,
      });
    }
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

// PATCH /api/donations/:id - edit postingan donasi & gambar oleh pemilik
router.patch('/:id', authenticateToken, upload.array('images', 4), async (req, res) => {
  const conn = await pool.getConnection();
  const uploadedFiles = req.files || [];
  const cleanupNewFiles = () => {
    uploadedFiles.forEach((f) => fs.unlink(f.path, () => {}));
  };

  try {
    const listingId = Number(req.params.id);
    const {
      title,
      description,
      item_condition,
      quantity,
      category_id,
      address,
      district,
      city,
      status,
      delete_image_ids,
      image_order,
    } = req.body;

    for (const f of uploadedFiles) {
      if (!verifyImageMagicBytes(f.path)) {
        cleanupNewFiles();
        return res.status(400).json({
          success: false,
          message: 'File gambar tidak valid atau bukan format JPG/PNG/WEBP asli.',
        });
      }
    }

    const [rows] = await conn.query(
      'SELECT listing_id, user_id, location_id FROM donation_listings WHERE listing_id = ?',
      [listingId]
    );
    if (rows.length === 0) {
      cleanupNewFiles();
      return res.status(404).json({ success: false, message: 'Barang donasi tidak ditemukan.' });
    }
    if (rows[0].user_id !== req.user.user_id) {
      cleanupNewFiles();
      return res.status(403).json({ success: false, message: 'Anda tidak memiliki izin mengubah postingan ini.' });
    }

    let deleteIds = [];
    if (delete_image_ids) {
      try {
        const parsed = typeof delete_image_ids === 'string' ? JSON.parse(delete_image_ids) : delete_image_ids;
        if (Array.isArray(parsed)) {
          deleteIds = parsed.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
        }
      } catch (_) {
        deleteIds = String(delete_image_ids)
          .split(',')
          .map((id) => Number(id.trim()))
          .filter((id) => Number.isInteger(id) && id > 0);
      }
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
        quantity !== undefined && quantity !== '' ? Math.max(0, parseInt(quantity, 10) || 0) : null,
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

    let urlsToDeleteFromDisk = [];
    if (deleteIds.length > 0) {
      const [imgRows] = await conn.query(
        'SELECT image_id, image_url FROM listing_images WHERE listing_id = ? AND image_id IN (?)',
        [listingId, deleteIds]
      );
      urlsToDeleteFromDisk = imgRows.map((r) => r.image_url);
      if (imgRows.length > 0) {
        await conn.query(
          'DELETE FROM listing_images WHERE listing_id = ? AND image_id IN (?)',
          [listingId, deleteIds]
        );
      }
    }

    const [maxRows] = await conn.query(
      'SELECT COALESCE(MAX(display_order), -1) AS max_order FROM listing_images WHERE listing_id = ?',
      [listingId]
    );
    let nextAppendOrder = Number(maxRows[0].max_order) + 1;

    const insertedNewImageIds = [];
    for (const file of uploadedFiles) {
      const [insImg] = await conn.query(
        'INSERT INTO listing_images (listing_id, image_url, display_order) VALUES (?, ?, ?)',
        [listingId, `/uploads/${file.filename}`, nextAppendOrder]
      );
      insertedNewImageIds.push(insImg.insertId);
      nextAppendOrder += 1;
    }

    if (image_order) {
      let parsedOrder = null;
      try {
        parsedOrder = typeof image_order === 'string' ? JSON.parse(image_order) : image_order;
      } catch (_) {
        parsedOrder = null;
      }
      if (Array.isArray(parsedOrder)) {
        for (let idx = 0; idx < parsedOrder.length; idx += 1) {
          const item = parsedOrder[idx];
          if (item && item.kind === 'existing' && Number(item.image_id) > 0) {
            await conn.query(
              'UPDATE listing_images SET display_order = ? WHERE listing_id = ? AND image_id = ?',
              [idx, listingId, Number(item.image_id)]
            );
          } else if (item && item.kind === 'new' && Number.isInteger(item.file_index)) {
            const newId = insertedNewImageIds[item.file_index];
            if (newId) {
              await conn.query(
                'UPDATE listing_images SET display_order = ? WHERE listing_id = ? AND image_id = ?',
                [idx, listingId, newId]
              );
            }
          }
        }
      }
    }

    await conn.commit();

    // Hapus file lama dari disk HANYA setelah transaksi database berhasil
    urlsToDeleteFromDisk.forEach((url) => deleteUploadedFile(url));

    const io = req.app.get('io');
    if (io) {
      const updatedCard = await fetchPublicDonationCard(listingId);
      if (updatedCard) {
        io.to('feed').to(`post:DONATION:${listingId}`).emit('post:updated', {
          context_type: 'DONATION',
          post: updatedCard,
        });
      }
    }

    return res.json({ success: true, message: 'Postingan donasi dan gambar berhasil diperbarui!' });
  } catch (err) {
    await conn.rollback();
    cleanupNewFiles();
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

    await conn.beginTransaction();

    const [rows] = await conn.query(
      `
      SELECT h.handover_id, h.handover_status, h.request_id, dr.listing_id, dr.requester_id, dr.quantity_requested,
             dl.user_id AS owner_id, dl.title AS listing_title, dl.quantity AS current_quantity
      FROM handovers h
      JOIN donation_requests dr ON h.request_id = dr.request_id
      JOIN donation_listings dl ON dr.listing_id = dl.listing_id
      WHERE h.handover_id = ?
      FOR UPDATE
      `,
      [handoverId]
    );

    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: 'Data serah terima tidak ditemukan.' });
    }

    const row = rows[0];
    if (row.owner_id !== req.user.user_id && row.requester_id !== req.user.user_id) {
      await conn.rollback();
      return res.status(403).json({
        success: false,
        message: 'Anda tidak memiliki izin untuk menyelesaikan serah terima ini.',
      });
    }

    if (row.handover_status === 'COMPLETED') {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message: 'Serah terima barang ini sudah dikonfirmasi selesai sebelumnya.',
      });
    }

    const remainingQty = Math.max(0, Number(row.current_quantity) - Number(row.quantity_requested || 1));
    const nextStatus = remainingQty <= 0 ? 'COMPLETED' : 'AVAILABLE';

    await conn.query(
      `UPDATE handovers SET handover_status = 'COMPLETED', handover_date = NOW() WHERE handover_id = ?`,
      [handoverId]
    );

    await conn.query(
      `UPDATE donation_listings SET quantity = ?, status = ? WHERE listing_id = ?`,
      [remainingQty, nextStatus, row.listing_id]
    );

    await createNotification(conn, req.app.get('io'), {
      userId: row.requester_id,
      type: 'HANDOVER_COMPLETED',
      title: 'Serah Terima Donasi Selesai',
      message: `Serah terima untuk "${row.listing_title}" telah dikonfirmasi selesai.`,
      linkUrl: `/detail-donation.html?id=${row.listing_id}`,
    });

    await conn.commit();

    const io = req.app.get('io');
    if (io) {
      io.to('feed').to(`post:DONATION:${row.listing_id}`).emit('post:status_updated', {
        context_type: 'DONATION',
        post_id: row.listing_id,
        status: nextStatus,
        quantity: remainingQty,
      });
      if (nextStatus === 'COMPLETED') {
        io.to('feed').to(`post:DONATION:${row.listing_id}`).emit('post:completed', {
          context_type: 'DONATION',
          post_id: row.listing_id,
          status: 'COMPLETED',
          quantity: remainingQty,
        });
      }
      io.to(`user:${row.requester_id}`).to(`user:${row.owner_id}`).emit('donation:request_updated', {
        listing_id: row.listing_id,
        request_id: row.request_id,
        handover_id: handoverId,
        handover_status: 'COMPLETED',
      });
    }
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
