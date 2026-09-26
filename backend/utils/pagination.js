// Phân trang phía server theo kiểu "chọn dùng".
//
// Quy ước: chỉ khi client gửi ?page=... thì endpoint mới đổi sang trả về
// { data, total, page, limit }. Không có tham số đó thì giữ nguyên hành vi cũ -
// trả về một mảng đơn thuần. Nhờ vậy shop-frontend và mọi đoạn mã sẵn có vẫn
// chạy y nguyên trong khi trang quản trị dần chuyển sang tải theo trang.

const PAGE_SIZE_DEFAULT = 20;
const PAGE_SIZE_MAX = 100;

const wantsPaging = (req) => req.query.page !== undefined;

// Đọc và kẹp lại tham số phân trang. Kẹp trần là để một client gửi
// ?limit=999999 không thể biến endpoint thành "tải toàn bộ bảng".
const parsePaging = (req) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(PAGE_SIZE_MAX, Math.max(1, parseInt(req.query.limit, 10) || PAGE_SIZE_DEFAULT));
  return { page, limit, offset: (page - 1) * limit };
};

// Gắn LIMIT/OFFSET vào câu truy vấn và đếm tổng số dòng bằng COUNT(*) OVER()
// trong cùng một lượt - rẻ hơn hẳn so với chạy thêm một truy vấn COUNT riêng.
//
// Trả về { sql, values } để caller tự chạy; cột total_count phải được loại bỏ
// khỏi từng dòng trước khi trả cho client (dùng stripTotal bên dưới).
const withPaging = (sql, values, { limit, offset }) => ({
  sql: `${sql} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
  values: [...values, limit, offset],
});

const stripTotal = (rows) => ({
  total: rows[0]?.total_count ?? 0,
  rows: rows.map(({ total_count, ...rest }) => rest),
});

module.exports = { wantsPaging, parsePaging, withPaging, stripTotal, PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX };
