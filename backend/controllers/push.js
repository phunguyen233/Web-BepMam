const db = require('../config/db');
const { isConfigured, getPublicKey } = require('../utils/webPush');

// Khóa công khai để trình duyệt tạo đăng ký. Trả về configured=false khi máy chủ
// chưa cấu hình VAPID, để giao diện ẩn hẳn nút bật thông báo thay vì cho người
// dùng bấm vào một thứ chắc chắn không chạy.
exports.getPublicKey = (req, res) => {
  res.json({ configured: isConfigured(), publicKey: getPublicKey() });
};

exports.subscribe = async (req, res, next) => {
  try {
    const { endpoint, keys } = req.body || {};
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return res.status(400).json({ error: 'Thiếu thông tin đăng ký nhận thông báo' });
    }

    // ON CONFLICT trên endpoint: cùng một trình duyệt đăng ký lại (đổi tài khoản,
    // cài lại ứng dụng) thì cập nhật bản ghi cũ thay vì tạo thêm - nếu không
    // người dùng sẽ nhận trùng thông báo cho mỗi đơn.
    await db.query(
      `INSERT INTO push_subscriptions (shop_id, branch_id, user_id, endpoint, p256dh, auth)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (endpoint) DO UPDATE
         SET shop_id = EXCLUDED.shop_id,
             branch_id = EXCLUDED.branch_id,
             user_id = EXCLUDED.user_id,
             p256dh = EXCLUDED.p256dh,
             auth = EXCLUDED.auth`,
      [req.user.shop_id, req.user.branch_id || null, req.user.id || null, endpoint, keys.p256dh, keys.auth]
    );

    res.json({ message: 'Đã bật thông báo đơn hàng mới trên thiết bị này' });
  } catch (error) {
    if (error.code === '42P01') {
      return res.status(503).json({
        error: 'Chưa tạo bảng thông báo đẩy. Hãy chạy backend/migrations/add_push_subscriptions.sql.',
      });
    }
    next(error);
  }
};

exports.unsubscribe = async (req, res, next) => {
  try {
    const { endpoint } = req.body || {};
    if (!endpoint) return res.status(400).json({ error: 'Thiếu endpoint' });
    await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND shop_id = $2', [endpoint, req.user.shop_id]);
    res.json({ message: 'Đã tắt thông báo trên thiết bị này' });
  } catch (error) {
    if (error.code === '42P01') return res.json({ message: 'Đã tắt' });
    next(error);
  }
};
