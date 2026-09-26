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

/**
 * =====================================================================
 * PHÂN QUYỀN CHO NHÂN VIÊN
 *
 * Trước đây chỉ có hai mức: verifyToken (ai đăng nhập cũng được, kể cả khách)
 * và verifyAdminToken (chỉ chủ quán). Không có mức ở giữa, nên toàn bộ phần
 * nghiệp vụ kho - nguyên liệu, công thức, nhập/xuất kho, vật tư - đều bị gán
 * verifyAdminToken và nhân viên nhận 403 ở mọi trang, dù thanh menu vẫn hiện
 * đầy đủ. Ba middleware dưới đây bổ sung mức còn thiếu.
 *
 * Nguyên tắc phân chia:
 *   - Việc VẬN HÀNH hằng ngày (nhập kho, xuất kho, đóng gói, xử lý đơn)
 *     -> nhân viên làm được.
 *   - Việc THIẾT LẬP và có hệ quả lâu dài (sửa công thức, xoá nguyên liệu,
 *     tạo khuyến mại) -> chỉ chủ quán.
 *   - Số liệu DOANH THU và LỢI NHUẬN -> chỉ chủ quán (xem utils/redactForRole).
 * =====================================================================
 */

const STAFF_ROLES = ['admin', 'superadmin', 'staff'];

// Lấy và kiểm tra token, gắn req.user. Trả về null nếu token hỏng (đã gửi lỗi).
const decodeToken = (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    res.status(401).json({ error: 'Không có token xác thực' });
    return null;
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role,
      shop_id: decoded.shop_id,
      branch_id: decoded.branch_id || null,
      api_key: decoded.api_key,
    };
    return req.user;
  } catch (error) {
    res.status(401).json({ error: 'Token không hợp lệ' });
    return null;
  }
};

/** Chủ quán và nhân viên đều dùng được, mọi thao tác. Dành cho việc vận hành. */
exports.verifyStaffToken = (req, res, next) => {
  const user = decodeToken(req, res);
  if (!user) return;
  if (!STAFF_ROLES.includes(user.role)) {
    return res.status(403).json({ error: 'Tài khoản của bạn không có quyền truy cập khu vực quản trị' });
  }
  next();
};

/** Nhân viên chỉ ĐỌC; mọi thao tác ghi dành riêng cho chủ quán. */
exports.verifyStaffReadOnly = (req, res, next) => {
  const user = decodeToken(req, res);
  if (!user) return;
  if (!STAFF_ROLES.includes(user.role)) {
    return res.status(403).json({ error: 'Tài khoản của bạn không có quyền truy cập khu vực quản trị' });
  }
  if (user.role === 'staff' && req.method !== 'GET') {
    return res.status(403).json({ error: 'Chỉ chủ cửa hàng mới được thay đổi mục này. Bạn vẫn xem được đầy đủ thông tin.' });
  }
  next();
};

/** Nhân viên xem/thêm/sửa được, nhưng không được XOÁ (thao tác không hoàn tác). */
exports.verifyStaffNoDelete = (req, res, next) => {
  const user = decodeToken(req, res);
  if (!user) return;
  if (!STAFF_ROLES.includes(user.role)) {
    return res.status(403).json({ error: 'Tài khoản của bạn không có quyền truy cập khu vực quản trị' });
  }
  if (user.role === 'staff' && req.method === 'DELETE') {
    return res.status(403).json({ error: 'Chỉ chủ cửa hàng mới được xóa mục này. Bạn có thể sửa lại thông tin thay vì xóa.' });
  }
  next();
};

/**
 * Chỉ cho nhân viên/chủ quán GHI, còn ai cũng ĐỌC được.
 *
 * Dùng cho các route mà storefront cần đọc công khai (sản phẩm, danh mục) nhưng
 * chỉ người trong cửa hàng mới được sửa.
 *
 * Vì sao cần: verifyTokenOrApiKey chỉ kiểm tra token có hợp lệ không, KHÔNG
 * kiểm tra vai trò. Nghĩa là bất kỳ khách hàng nào đăng ký trên web bán hàng
 * cũng nhận được một JWT gọi thẳng được POST/PUT/DELETE /api/products và
 * /api/categories. Đã thử thực tế: tài khoản khách gọi POST /api/customers trả
 * về 201 (tạo thật) và DELETE /api/products/:id vào được tới controller.
 *
 * Đặt SAU verifyTokenOrApiKey trong chuỗi middleware để req.user đã có sẵn.
 */
exports.restrictWritesToStaff = (req, res, next) => {
  if (req.method === 'GET') return next();

  const role = req.user?.role;
  if (STAFF_ROLES.includes(role)) return next();

  // 'shop' là storefront xác thực bằng x-api-key. Nó chỉ cần đọc danh mục hàng
  // hoá; mọi thao tác ghi của khách đi qua /orders và /customers riêng.
  return res.status(403).json({ error: 'Tài khoản của bạn không có quyền thay đổi dữ liệu này' });
};
