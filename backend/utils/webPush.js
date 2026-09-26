const db = require('../config/db');

// Thông báo đẩy (Web Push): báo đơn mới ngay cả khi đã đóng tab trình duyệt.
//
// Khác với socket hiện có - socket chỉ sống khi trang đang mở. Chủ quán đóng máy
// đi làm việc khác thì không hay biết có đơn, đó chính là lúc cần được báo nhất.
//
// Cần hai biến môi trường VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY. Sinh cặp khóa
// một lần bằng:  npx web-push generate-vapid-keys
// Chưa cấu hình thì toàn bộ phần này tự tắt, mọi thứ còn lại chạy bình thường.
let webpush = null;
let configured = false;

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:admin@bepmam.local';

try {
  if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
    webpush = require('web-push');
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    configured = true;
  } else {
    console.warn('[webPush] Chưa cấu hình VAPID keys - tính năng thông báo đẩy đang tắt.');
  }
} catch (error) {
  console.error('[webPush] Không khởi tạo được web-push:', error.message);
}

const isConfigured = () => configured;
const getPublicKey = () => VAPID_PUBLIC_KEY;

// Gửi thông báo tới mọi thiết bị đã đăng ký của một cửa hàng.
//
// Cũng như ghi nhật ký: GỬI THÔNG BÁO KHÔNG ĐƯỢC LÀM HỎNG NGHIỆP VỤ. Đơn hàng
// phải được tạo thành công kể cả khi dịch vụ đẩy của Google/Apple đang lỗi.
const sendToShop = async (shopId, payload, { branchId = null } = {}) => {
  if (!configured || !shopId) return;

  try {
    const values = [shopId];
    let branchFilter = '';
    if (branchId) {
      values.push(branchId);
      // branch_id NULL nghĩa là "theo dõi cả cửa hàng" (tài khoản chủ quán).
      branchFilter = ` AND (branch_id IS NULL OR branch_id = $${values.length})`;
    }

    const result = await db.query(
      `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE shop_id = $1${branchFilter}`,
      values
    );

    const body = JSON.stringify(payload);
    const staleIds = [];

    await Promise.all(result.rows.map(async (row) => {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          body
        );
      } catch (error) {
        // 404/410 nghĩa là người dùng đã gỡ ứng dụng hoặc thu hồi quyền - dọn đi
        // để lần sau không gửi vào chỗ trống mãi.
        if (error.statusCode === 404 || error.statusCode === 410) {
          staleIds.push(row.id);
        } else {
          console.error('[webPush] Gửi thất bại:', error.statusCode, error.body || error.message);
        }
      }
    }));

    if (staleIds.length > 0) {
      await db.query('DELETE FROM push_subscriptions WHERE id = ANY($1::int[])', [staleIds]);
    }
  } catch (error) {
    // Bảng chưa tạo (chưa chạy migration) cũng rơi vào đây - im lặng bỏ qua.
    if (error.code !== '42P01') {
      console.error('[webPush] Lỗi khi gửi thông báo:', error.message);
    }
  }
};

module.exports = { isConfigured, getPublicKey, sendToShop };
