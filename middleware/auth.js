const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'sirkula_super_secret_jwt_key_2026';

/**
 * Middleware wajib untuk memverifikasi JWT Bearer token pada endpoint terproteksi.
 */
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Akses ditolak. Silakan masuk terlebih dahulu.',
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    return next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Sesi telah berakhir atau token tidak valid.',
    });
  }
}

/**
 * Middleware opsional untuk membaca user jika token tersedia tanpa memblokir tamu.
 */
function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (token) {
    try {
      req.user = jwt.verify(token, JWT_SECRET);
    } catch (_) {
      req.user = null;
    }
  }
  return next();
}

module.exports = {
  authenticateToken,
  optionalAuth,
  JWT_SECRET,
};
