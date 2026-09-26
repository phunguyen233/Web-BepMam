const { Pool, types } = require('pg');
require('dotenv').config();

// =====================================================================
// MÚI GIỜ - phần dễ sai nhất trong toàn bộ hệ thống, nên chốt rõ ở đây.
//
// Hiện trạng đã kiểm chứng trực tiếp trên database đang chạy:
//   - orders.created_at  : `timestamp` (KHÔNG có múi giờ), giá trị đang lưu là
//                          GIỜ VIỆT NAM. Ví dụ một đơn lúc 15:47 chiều được lưu
//                          đúng là '2026-09-23 15:47:13'.
//   - orders.delivery_time: `timestamptz` (CÓ múi giờ) - kiểu khác hẳn.
//   - Session mặc định của database lại là UTC, nên CURRENT_TIMESTAMP trả về
//     giờ UTC. Tức là nếu cứ để vậy, các bản ghi MỚI sẽ lưu giờ UTC trong khi
//     bản ghi CŨ lưu giờ Việt Nam - lệch nhau 7 tiếng ngay trong cùng một cột.
//
// Hai thiết lập dưới đây khoá chặt quy ước "cột timestamp không múi giờ luôn
// mang giờ cửa hàng", để nó đúng một cách có chủ đích thay vì tình cờ.
// =====================================================================

const SHOP_TIMEZONE = process.env.SHOP_TIMEZONE || 'Asia/Ho_Chi_Minh';
// Việt Nam không dùng giờ mùa hè và giữ nguyên +07:00 từ 1975, nên một độ lệch
// cố định là đủ và chính xác. Đổi múi giờ thì phải đổi kèm giá trị này.
const SHOP_UTC_OFFSET = process.env.SHOP_UTC_OFFSET || '+07:00';

// Diễn giải cột `timestamp without time zone` theo ĐÚNG múi giờ cửa hàng.
//
// Mặc định, node-pg đọc loại cột này theo múi giờ của tiến trình Node. Nghĩa là
// cùng một bản ghi sẽ ra hai kết quả khác nhau tuỳ máy chủ đặt ở đâu: chạy trên
// Render (UTC) thì mọi mốc thời gian bị đẩy muộn 7 tiếng so với khi chạy trên
// máy lập trình viên ở Việt Nam. Ghim cứng độ lệch ở đây để kết quả không còn
// phụ thuộc vào nơi triển khai.
const TIMESTAMP_OID = 1114;
types.setTypeParser(TIMESTAMP_OID, (value) => {
  if (value === null) return null;
  // '2026-09-23 15:47:13.639905' -> '2026-09-23T15:47:13.639905+07:00'
  return new Date(`${value.replace(' ', 'T')}${SHOP_UTC_OFFSET}`);
});

const pool = new Pool({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT, 10),
  database: process.env.DB_DATABASE,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  ssl: {
    rejectUnauthorized: false,
  },
});

// Đặt múi giờ cho TỪNG kết nối mới.
//
// Không dùng tham số `options: '-c timezone=...'` của Pool: đã thử trực tiếp trên
// database đang chạy và nó bị bỏ qua hoàn toàn (session vẫn báo UTC), nhiều khả
// năng do đi qua connection pooler. Chạy một câu SET khi kết nối mở ra thì chắc
// chắn có hiệu lực.
//
// Nhờ vậy CURRENT_TIMESTAMP ghi ra giờ Việt Nam, khớp với dữ liệu sẵn có, và
// date_trunc('day', ...) gom đúng theo ngày mà cửa hàng thật sự trải qua.
pool.on('connect', (client) => {
  client.query(`SET TIME ZONE '${SHOP_TIMEZONE}'`).catch((err) => {
    console.error('[db] Không đặt được múi giờ cho kết nối:', err.message);
  });
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
  SHOP_TIMEZONE,
  SHOP_UTC_OFFSET,
};
