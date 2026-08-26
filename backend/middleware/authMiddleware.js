const jwt = require('jsonwebtoken');
const db = require('../config/db');
require('dotenv').config();

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

/**
 * Verify JWT token and extract user info + shop_id
 * Attaches user to req.user
 */
exports.verifyToken = (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
      return res.status(401).json({ error: 'Không có token xác thực' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);

    // Extract user info and shop_id from token
    req.user = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role,
      shop_id: decoded.shop_id,
      branch_id: decoded.branch_id || null,
      api_key: decoded.api_key
    };

    next();
  } catch (error) {
    return res.status(401).json({ error: 'Token không hợp lệ' });
  }
};

/**
 * Verify token and ensure user is admin
 */
exports.verifyAdminToken = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    console.log('verifyAdminToken authHeader:', authHeader);
    const token = authHeader?.split(' ')[1];

    if (!token) {
      return res.status(401).json({ error: 'Không có token xác thực' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    console.log('verifyAdminToken decoded:', decoded);
    
    if (decoded.role !== 'admin' && decoded.role !== 'superadmin') {
      return res.status(403).json({ error: 'Chỉ quản trị viên hoặc superadmin mới được truy cập' });
    }

    req.user = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role,
      shop_id: decoded.shop_id,
      branch_id: decoded.branch_id || null,
      api_key: decoded.api_key
    };

    next();
  } catch (error) {
    return res.status(401).json({ error: 'Token không hợp lệ' });
  }
};

/**
 * Verify token using API key (for shop frontend/app)
 */
exports.verifyApiKey = (req, res, next) => {
  try {
    const apiKey = req.headers['x-api-key'];

    if (!apiKey) {
      return res.status(401).json({ error: 'Không có API key' });
    }

    const db = require('../config/db');
    db.query('SELECT * FROM shops WHERE api_key = $1', [apiKey], (err, result) => {
      if (err || result.rows.length === 0) {
        return res.status(401).json({ error: 'API key không hợp lệ' });
      }

      req.shop = result.rows[0];
      req.user = {
        shop_id: result.rows[0].id,
        role: 'shop'
      };
      next();
    });
  } catch (error) {
    return res.status(401).json({ error: 'API key không hợp lệ' });
  }
};

/**
 * Combined auth: accepts either JWT token or x-api-key header
 * For shop-frontend public endpoints
 */
exports.verifyTokenOrApiKey = async (req, res, next) => {
  try {
    // Check for JWT token first
    const token = req.headers.authorization?.split(' ')[1];
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = {
          id: decoded.id,
          email: decoded.email,
          role: decoded.role,
          shop_id: decoded.shop_id,
          branch_id: decoded.branch_id || null,
          api_key: decoded.api_key
        };
        return next();
      } catch (e) {
        // Token invalid, continue to check API key
      }
    }

    // Check for API key
    const apiKey = req.headers['x-api-key'];
    if (apiKey) {
      const result = await db.query('SELECT * FROM shops WHERE api_key = $1', [apiKey]);
      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'API key không hợp lệ' });
      }
      req.shop = result.rows[0];
      req.user = {
        shop_id: result.rows[0].id,
        role: 'shop'
      };
      return next();
    }

    return res.status(401).json({ error: 'Cần đăng nhập để tiếp tục' });
  } catch (error) {
    return res.status(401).json({ error: 'Xác thực không hợp lệ' });
  }
};
