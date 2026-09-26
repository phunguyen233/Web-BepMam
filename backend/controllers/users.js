const db = require('../config/db');
const { logActivity } = require('../utils/activityLog');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { generateApiKey } = require('../utils/apiKeyGenerator');
const { getDefaultBranchId } = require('../utils/branchScope');
const { OAuth2Client } = require('google-auth-library');
const crypto = require('crypto');
require('dotenv').config();

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || 'postmessage';
const oauth2Client = new OAuth2Client(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI);

// Hàm validate email
const validateEmail = (email) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

const getShopIdFromApiKey = async (apiKey) => {
  if (!apiKey) return null;
  const result = await db.query('SELECT id FROM shops WHERE api_key = $1', [apiKey]);
  return result.rows.length > 0 ? result.rows[0].id : null;
};

const buildJwtToken = (user) => {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      shop_id: user.shop_id,
      branch_id: user.branch_id || null,
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
};

const createCustomerAccount = async ({ email, name, shopId }) => {
  const userName = name || email.split('@')[0];
  const randomPassword = crypto.randomBytes(16).toString('hex');
  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(randomPassword, salt);

  const userResult = await db.query(
    'INSERT INTO users (name, email, password, role, shop_id) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role, shop_id, created_at',
    [userName, email, hashedPassword, 'customer', shopId]
  );
  const user = userResult.rows[0];

  const codeResult = await db.query(
    `SELECT COALESCE(MAX(CAST(SUBSTRING(customer_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
                       FROM customers WHERE shop_id = $1 AND customer_code LIKE 'KH%'`,
    [shopId]
  );
  const nextNumber = codeResult.rows[0].next_number;
  const customer_code = 'KH' + nextNumber.toString();
  const branchId = await getDefaultBranchId(shopId);

  await db.query(
    'INSERT INTO customers (user_id, name, phone, address, total_spent, shop_id, customer_code, branch_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [user.id, userName, null, null, 0, shopId, customer_code, branchId]
  );

  return user;
};

const findOrCreateCustomerByEmail = async ({ email, name, shopId }) => {
  const result = await db.query(
    'SELECT id, name, email, role, shop_id, created_at FROM users WHERE email = $1 AND shop_id = $2',
    [email, shopId]
  );

  if (result.rows.length > 0) {
    const existingUser = result.rows[0];
    if (existingUser.role !== 'customer') {
      throw { status: 403, message: 'Tài khoản này không thể đăng nhập bằng Google tại đây' };
    }
    return existingUser;
  }

  return await createCustomerAccount({ email, name, shopId });
};

const verifyGoogleIdToken = async (idToken) => {
  if (!GOOGLE_CLIENT_ID) {
    throw { status: 500, message: 'Google client id chưa được cấu hình' };
  }

  const ticket = await oauth2Client.verifyIdToken({ idToken, audience: GOOGLE_CLIENT_ID });
  const payload = ticket.getPayload();
  if (!payload?.email) {
    throw { status: 400, message: 'Không thể xác thực email Google' };
  }
  return payload;
};

// ĐĂNG KÝ ADMIN (chỉ cho admin-frontend)
exports.registerAdmin = async (req, res, next) => {
  try {
    const { name, email, password, shop_name, shop_email } = req.body;

    // Validate input
    if (!name || !email || !password || !shop_name) {
      return res.status(400).json({ error: 'Tên, email, mật khẩu và tên cửa hàng là bắt buộc' });
    }

    if (!validateEmail(email)) {
      return res.status(400).json({ error: 'Định dạng email không hợp lệ' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự' });
    }

    // Kiểm tra email đã tồn tại
    const existingUser = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existingUser.rows.length > 0) {
      return res.status(409).json({ error: 'Email đã được đăng ký' });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Generate API key
    const apiKey = generateApiKey();

    // Create shop first
    const shopResult = await db.query(
      'INSERT INTO shops (name, email, api_key) VALUES ($1, $2, $3) RETURNING id, name, email, api_key, created_at',
      [shop_name, shop_email || null, apiKey]
    );
    
    const shopId = shopResult.rows[0].id;

    // Create user with shop_id
    const userResult = await db.query(
      'INSERT INTO users (name, email, password, role, shop_id) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role, shop_id, created_at',
      [name, email, hashedPassword, 'admin', shopId]
    );

    const user = userResult.rows[0];

    // Create JWT token
    const token = jwt.sign(
      { 
        id: user.id, 
        email: user.email, 
        role: user.role, 
        shop_id: user.shop_id,
        api_key: apiKey
      },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      message: 'Admin registered successfully',
      user: {
        ...user,
        api_key: apiKey
      },
      token,
      shop: shopResult.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

// ĐĂNG KÝ KHÁCH HÀNG (chỉ cho shop-frontend và ShopAIApp)
exports.register = async (req, res, next) => {
  try {
    const { name, ten_dang_nhap, ho_ten, email, mat_khau, password, phone, address, shop_id, api_key } = req.body;
    const userName = (name || ten_dang_nhap || ho_ten || '').trim();
    const userPassword = password || mat_khau;
    const apiKeyHeader = req.headers['x-api-key'] || req.headers['X-API-Key'];

    // Validate input
    if (!userName || !email || !userPassword) {
      return res.status(400).json({ error: 'Tên, email và mật khẩu là bắt buộc' });
    }

    if (!validateEmail(email)) {
      return res.status(400).json({ error: 'Định dạng email không hợp lệ' });
    }

    if (userPassword.length < 6) {
      return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự' });
    }

    let resolvedShopId = null;
    if (apiKeyHeader) {
      resolvedShopId = await getShopIdFromApiKey(apiKeyHeader);
      if (!resolvedShopId) {
        return res.status(401).json({ error: 'API key cửa hàng không hợp lệ' });
      }
    } else if (shop_id && api_key) {
      const shopExists = await db.query(
        'SELECT id FROM shops WHERE id = $1 AND api_key = $2',
        [shop_id, api_key]
      );
      if (shopExists.rows.length === 0) {
        return res.status(401).json({ error: 'Thông tin xác thực cửa hàng không hợp lệ' });
      }
      resolvedShopId = shop_id;
    } else {
      return res.status(400).json({ error: 'Cần có API key cửa hàng để đăng ký khách hàng' });
    }

    // Kiểm tra email đã tồn tại
    const existingUser = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existingUser.rows.length > 0) {
      return res.status(409).json({ error: 'Email đã được đăng ký' });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(userPassword, salt);

    // Tạo user mới với role customer
    const userResult = await db.query(
      'INSERT INTO users (name, email, password, role, shop_id) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role, shop_id, created_at',
      [userName, email, hashedPassword, 'customer', resolvedShopId]
    );
    const user = userResult.rows[0];

    // Create linked customer record for this user
    const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(customer_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
                       FROM customers WHERE shop_id = $1 AND customer_code LIKE 'KH%'`;
    const codeResult = await db.query(codeQuery, [resolvedShopId]);
    const nextNumber = codeResult.rows[0].next_number;
    const customer_code = 'KH' + nextNumber.toString();
    const branchId = await getDefaultBranchId(resolvedShopId);

    await db.query(
      'INSERT INTO customers (user_id, name, phone, address, total_spent, shop_id, customer_code, branch_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [user.id, userName, phone || null, address || null, 0, resolvedShopId, customer_code, branchId]
    );

    res.status(201).json({
      message: 'User registered successfully',
      user
    });
  } catch (error) {
    next(error);
  }
};

// ĐĂNG NHẬP
exports.login = async (req, res, next) => {
  try {
    const { email, ten_dang_nhap, mat_khau, password } = req.body;
    const identifier = email || ten_dang_nhap;
    const userPassword = password || mat_khau;
    const apiKeyHeader = req.headers['x-api-key'] || req.headers['X-API-Key'];

    // Validate input
    if (!identifier || !userPassword) {
      return res.status(400).json({ error: 'Email/tên đăng nhập và mật khẩu là bắt buộc' });
    }

    let user;
    let resolvedShopId = null;

    if (apiKeyHeader) {
      resolvedShopId = await getShopIdFromApiKey(apiKeyHeader);
      if (!resolvedShopId) {
        return res.status(401).json({ error: 'API key cửa hàng không hợp lệ' });
      }

      // Tìm user theo email hoặc tên đăng nhập trong cùng shop
      const result = await db.query(
        'SELECT * FROM users WHERE (email = $1 OR name = $1) AND shop_id = $2',
        [identifier, resolvedShopId]
      );
      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'Sai thông tin đăng nhập hoặc không đúng cửa hàng' });
      }

      user = result.rows[0];

      if (user.role !== 'customer') {
        return res.status(403).json({ error: 'Chỉ tài khoản khách hàng mới được đăng nhập tại đây' });
      }
    } else {
      // Admin login from admin frontend does not require shop API key
      const result = await db.query(
        'SELECT * FROM users WHERE email = $1 OR name = $1',
        [identifier]
      );
      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'Email hoặc mật khẩu không đúng' });
      }

      user = result.rows[0];

      if (user.role !== 'admin' && user.role !== 'superadmin' && user.role !== 'staff') {
        return res.status(403).json({ error: 'Chỉ tài khoản quản trị viên, nhân viên hoặc superadmin mới được đăng nhập tại đây' });
      }

      resolvedShopId = user.shop_id;
    }

    // Kiểm tra password
    const isPasswordValid = await bcrypt.compare(userPassword, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Email hoặc mật khẩu không đúng' });
    }

    // Tạo JWT token
    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        shop_id: user.shop_id,
        branch_id: user.branch_id || null,
      },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    // Mỗi shop có một api_key riêng - trả về kèm theo để admin-frontend dùng
    // cho nút "Xem cửa hàng" (mở đúng shop-frontend của tài khoản đó).
    let shopApiKey = null;
    if (resolvedShopId) {
      const shopResult = await db.query('SELECT api_key FROM shops WHERE id = $1', [resolvedShopId]);
      shopApiKey = shopResult.rows[0]?.api_key || null;
    }

    res.json({
      message: 'Login successful',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        shop_id: user.shop_id,
        branch_id: user.branch_id || null,
        created_at: user.created_at,
        api_key: shopApiKey
      },
      token
    });
  } catch (error) {
    next(error);
  }
};

exports.googleLoginWithIdToken = async (req, res, next) => {
  try {
    const { idToken } = req.body;
    const apiKeyHeader = req.headers['x-api-key'] || req.headers['X-API-Key'];
    if (!idToken) {
      return res.status(400).json({ message: 'idToken là bắt buộc' });
    }
    if (!apiKeyHeader) {
      return res.status(400).json({ message: 'X-API-Key là bắt buộc' });
    }

    const shopId = await getShopIdFromApiKey(apiKeyHeader);
    if (!shopId) {
      return res.status(401).json({ message: 'X-API-Key không hợp lệ' });
    }

    const payload = await verifyGoogleIdToken(idToken);
    const user = await findOrCreateCustomerByEmail({ email: payload.email, name: payload.name || payload.email.split('@')[0], shopId });
    const token = buildJwtToken(user);

    res.json({ message: 'Đăng nhập Google thành công', token, user });
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({ message: error.message });
    }
    next(error);
  }
};

exports.googleLoginWithCode = async (req, res, next) => {
  try {
    const { code } = req.body;
    const apiKeyHeader = req.headers['x-api-key'] || req.headers['X-API-Key'];
    if (!code) {
      return res.status(400).json({ message: 'Code là bắt buộc' });
    }
    if (!apiKeyHeader) {
      return res.status(400).json({ message: 'X-API-Key là bắt buộc' });
    }

    const shopId = await getShopIdFromApiKey(apiKeyHeader);
    if (!shopId) {
      return res.status(401).json({ message: 'X-API-Key không hợp lệ' });
    }

    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
      return res.status(500).json({ message: 'Google OAuth client id/secret chưa được cấu hình' });
    }

    const tokenResponse = await oauth2Client.getToken({
      code,
      redirect_uri: GOOGLE_REDIRECT_URI,
    });
    const idToken = tokenResponse.tokens.id_token;
    if (!idToken) {
      return res.status(500).json({ message: 'Không nhận được id_token từ Google' });
    }

    const payload = await verifyGoogleIdToken(idToken);
    const user = await findOrCreateCustomerByEmail({ email: payload.email, name: payload.name || payload.email.split('@')[0], shopId });
    const token = buildJwtToken(user);

    res.json({ message: 'Đăng nhập Google thành công', token, user });
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({ message: error.message });
    }
    next(error);
  }
};

// Middleware xác thực token
exports.verifyToken = (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) {
      return res.status(401).json({ error: 'Không có token xác thực' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Token không hợp lệ hoặc đã hết hạn' });
  }
};

// Middleware xác thực API key
exports.verifyApiKey = async (req, res, next) => {
  try {
    const apiKey = req.headers['x-api-key'];
    if (!apiKey) {
      return res.status(401).json({ error: 'Cần có API key' });
    }

    const result = await db.query('SELECT id FROM shops WHERE api_key = $1', [apiKey]);
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'API key không hợp lệ' });
    }

    req.shopId = result.rows[0].id;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'API key không hợp lệ' });
  }
};

// Lấy API key của shop hiện tại
exports.getCurrentShopApiKey = async (req, res, next) => {
  try {
    const { user } = req;
    
    if (!user || !user.shop_id) {
      return res.status(404).json({ error: 'Người dùng chưa có cửa hàng' });
    }

    const result = await db.query(
      'SELECT id, name, email, api_key, created_at FROM shops WHERE id = $1',
      [user.shop_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy cửa hàng' });
    }

    // Tạo lại API key làm web bán hàng ngoài mất kết nối tức thì - đúng loại
    // thao tác mà sau này người ta sẽ cần tra "ai làm, lúc nào".
    await logActivity({ req }, {
      action: 'shop.regenerate_api_key',
      entity_type: 'shop',
      entity_id: user.shop_id,
      entity_label: result.rows[0].name,
    });

    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

// Tạo lại API key mới cho shop hiện tại
exports.regenerateApiKey = async (req, res, next) => {
  try {
    const { user } = req;

    if (!user || !user.shop_id) {
      return res.status(404).json({ error: 'Người dùng chưa có cửa hàng' });
    }

    // Kiểm tra lại vai trò ngay tại đây, không chỉ dựa vào middleware ở route.
    // Đổi API key làm web bán hàng ngoài mất kết nối tức thì, nên đây là chỗ
    // đáng để chịu một lần kiểm tra thừa: nếu sau này ai đó gắn lại route với
    // middleware nhẹ hơn, lớp chặn này vẫn còn.
    if (user.role !== 'admin' && user.role !== 'superadmin') {
      return res.status(403).json({ error: 'Chỉ chủ cửa hàng mới được tạo lại API key' });
    }

    const newApiKey = generateApiKey();

    const result = await db.query(
      'UPDATE shops SET api_key = $1 WHERE id = $2 RETURNING id, name, email, api_key, created_at',
      [newApiKey, user.shop_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy cửa hàng' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.getStaffs = async (req, res, next) => {
  try {
    const shopId = req.user?.shop_id;
    if (!shopId) {
      return res.status(400).json({ error: 'Cần có mã cửa hàng' });
    }
    const result = await db.query(
      `SELECT u.id, u.name, u.email, u.role, u.shop_id, u.branch_id, b.name AS branch_name, u.created_at
       FROM users u
       LEFT JOIN branches b ON b.id = u.branch_id
       WHERE u.role = $1 AND u.shop_id = $2 ORDER BY u.created_at DESC`,
      ['staff', shopId]
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getAllUsers = async (req, res, next) => {
  try {
    const result = await db.query('SELECT id, name, email, role, shop_id, created_at FROM users ORDER BY id');
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getUserById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query('SELECT id, name, email, role, shop_id, created_at FROM users WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createStaff = async (req, res, next) => {
  try {
    const { name, email, password, branch_id } = req.body;
    const tokenShopId = req.user?.shop_id;

    if (!tokenShopId) {
      return res.status(400).json({ error: 'Cần có mã cửa hàng để tạo tài khoản nhân viên' });
    }
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Tên, email và mật khẩu là bắt buộc' });
    }
    if (!branch_id) {
      return res.status(400).json({ error: 'Vui lòng chọn chi nhánh cho nhân viên' });
    }

    if (!validateEmail(email)) {
      return res.status(400).json({ error: 'Định dạng email không hợp lệ' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự' });
    }

    const branchCheck = await db.query('SELECT id FROM branches WHERE id = $1 AND shop_id = $2', [branch_id, tokenShopId]);
    if (branchCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Chi nhánh không tồn tại hoặc không thuộc cửa hàng của bạn' });
    }

    const existingUser = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existingUser.rows.length > 0) {
      return res.status(409).json({ error: 'Email đã tồn tại' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const result = await db.query(
      'INSERT INTO users (name, email, password, role, shop_id, branch_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, name, email, role, shop_id, branch_id, created_at',
      [name, email, hashedPassword, 'staff', tokenShopId, branch_id]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updateStaff = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, email, role, branch_id } = req.body;
    const tokenShopId = req.user?.shop_id;

    // Lấy thông tin user cần update
    const userResult = await db.query('SELECT * FROM users WHERE id = $1', [id]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng' });
    }

    const targetUser = userResult.rows[0];

    // Chỉ cho phép update nhân viên trong shop của admin
    if (targetUser.shop_id !== tokenShopId) {
      return res.status(403).json({ error: 'Không thể cập nhật người dùng thuộc cửa hàng khác' });
    }

    // Không cho phép thay đổi role của admin hoặc superadmin
    if (targetUser.role === 'admin' || targetUser.role === 'superadmin') {
      return res.status(403).json({ error: 'Không thể chỉnh sửa tài khoản quản trị viên hoặc superadmin' });
    }

    // Nếu role được gửi, chỉ allow role = 'staff' hoặc 'customer'
    let finalRole = targetUser.role;
    if (role && (role === 'staff' || role === 'customer')) {
      finalRole = role;
    } else if (role) {
      return res.status(400).json({ error: 'Vai trò không hợp lệ. Chỉ cho phép nhân viên hoặc khách hàng' });
    }

    let finalBranchId = targetUser.branch_id;
    if (branch_id !== undefined) {
      if (branch_id === null) {
        finalBranchId = null;
      } else {
        const branchCheck = await db.query('SELECT id FROM branches WHERE id = $1 AND shop_id = $2', [branch_id, tokenShopId]);
        if (branchCheck.rows.length === 0) {
          return res.status(400).json({ error: 'Chi nhánh không tồn tại hoặc không thuộc cửa hàng của bạn' });
        }
        finalBranchId = branch_id;
      }
    }

    const result = await db.query(
      'UPDATE users SET name = $1, email = $2, role = $3, branch_id = $4 WHERE id = $5 RETURNING id, name, email, role, shop_id, branch_id, created_at',
      [name || targetUser.name, email || targetUser.email, finalRole, finalBranchId, id]
    );

    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deleteStaff = async (req, res, next) => {
  try {
    const { id } = req.params;
    const tokenShopId = req.user?.shop_id;

    // Lấy thông tin user cần xóa
    const userResult = await db.query('SELECT * FROM users WHERE id = $1', [id]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng' });
    }

    const targetUser = userResult.rows[0];

    // Chỉ cho phép xóa nhân viên trong shop của admin
    if (targetUser.shop_id !== tokenShopId) {
      return res.status(403).json({ error: 'Không thể xóa người dùng thuộc cửa hàng khác' });
    }

    // Không cho phép xóa admin hoặc superadmin
    if (targetUser.role === 'admin' || targetUser.role === 'superadmin') {
      return res.status(403).json({ error: 'Không thể xóa tài khoản quản trị viên hoặc superadmin' });
    }

    await db.query('DELETE FROM users WHERE id = $1 RETURNING id', [id]);

    await logActivity({ req }, {
      action: 'staff.delete',
      entity_type: 'user',
      entity_id: Number(id),
      entity_label: targetUser.name || targetUser.email,
      branch_id: targetUser.branch_id,
      detail: { role: targetUser.role, email: targetUser.email },
    });

    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    next(error);
  }
};
