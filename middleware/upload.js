const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const uploadDir = path.join(__dirname, '..', 'public', 'uploads');
const profileUploadDir = path.join(uploadDir, 'profiles');
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(profileUploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : '.jpg';
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    cb(null, `sirkula-${uniqueSuffix}${safeExt}`);
  },
});

const fileFilter = (_req, file, cb) => {
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Format file harus berupa JPG, PNG, WEBP, atau GIF.'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
    files: 4,
  },
});

// Strict upload configuration for user profile photos (JPG, JPEG, PNG, WEBP; max 2 MB)
const PROFILE_ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const PROFILE_ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const profileStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, profileUploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = PROFILE_ALLOWED_EXTS.has(ext) ? ext : '.jpg';
    const userId = req.user && req.user.user_id ? req.user.user_id : 'u';
    const rand = crypto.randomBytes(6).toString('hex');
    cb(null, `profile-${userId}-${Date.now()}-${rand}${safeExt}`);
  },
});

const profileFileFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!PROFILE_ALLOWED_MIMES.has(file.mimetype) || !PROFILE_ALLOWED_EXTS.has(ext)) {
    return cb(new Error('Format foto profil harus JPG, JPEG, PNG, atau WEBP.'), false);
  }
  return cb(null, true);
};

const profilePhotoUpload = multer({
  storage: profileStorage,
  fileFilter: profileFileFilter,
  limits: {
    fileSize: 2 * 1024 * 1024, // 2 MB
    files: 1,
  },
});

/**
 * Verifikasi magic bytes file gambar agar tidak hanya mengandalkan MIME type dari client.
 */
function verifyImageMagicBytes(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);

    if (bytesRead < 4) return false;
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytesRead >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return true;
    }
    // WEBP: RIFF....WEBP
    if (
      bytesRead >= 12 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
}

/**
 * Hapus file foto profil lama secara aman (mencegah path traversal & tidak menghapus avatar default).
 */
function deleteOldProfilePhoto(photoUrl) {
  if (!photoUrl || typeof photoUrl !== 'string') return;
  if (!photoUrl.startsWith('/uploads/profiles/')) return;

  const fileName = path.basename(photoUrl);
  if (!fileName || fileName === '.' || fileName === '..') return;

  const resolvedPath = path.resolve(profileUploadDir, fileName);
  const resolvedBase = path.resolve(profileUploadDir);
  if (!resolvedPath.startsWith(resolvedBase + path.sep)) return;

  if (fs.existsSync(resolvedPath)) {
    fs.unlink(resolvedPath, (err) => {
      if (err) console.error('Failed to delete old profile photo:', err.message);
    });
  }
}

/**
 * Hapus file upload lokal secara aman (mencegah path traversal & tidak menghapus gambar default di /images/).
 */
function deleteUploadedFile(fileUrl) {
  if (!fileUrl || typeof fileUrl !== 'string') return;
  if (!fileUrl.startsWith('/uploads/')) return;

  // Delegate profile photos to profile helper
  if (fileUrl.startsWith('/uploads/profiles/')) {
    deleteOldProfilePhoto(fileUrl);
    return;
  }

  const fileName = path.basename(fileUrl);
  if (!fileName || fileName === '.' || fileName === '..') return;

  const resolvedPath = path.resolve(uploadDir, fileName);
  const resolvedBase = path.resolve(uploadDir);
  if (!resolvedPath.startsWith(resolvedBase + path.sep)) return;

  if (fs.existsSync(resolvedPath)) {
    fs.unlink(resolvedPath, (err) => {
      if (err) console.error('Failed to delete uploaded file:', err.message);
    });
  }
}

upload.profilePhotoUpload = profilePhotoUpload;
upload.verifyImageMagicBytes = verifyImageMagicBytes;
upload.deleteOldProfilePhoto = deleteOldProfilePhoto;
upload.deleteUploadedFile = deleteUploadedFile;

module.exports = upload;
