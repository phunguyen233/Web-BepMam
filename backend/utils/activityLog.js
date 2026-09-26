const db = require('../config/db');

// Ghi nhật ký thao tác.
//
// Nguyên tắc quan trọng: GHI NHẬT KÝ KHÔNG BAO GIỜ ĐƯỢC LÀM HỎNG NGHIỆP VỤ.
// Nếu bảng activity_logs chưa được tạo (chưa chạy migration), hoặc việc ghi lỗi
// vì bất kỳ lý do gì, thao tác chính vẫn phải thành công. Vì vậy mọi lỗi ở đây
// đều được nuốt lại và chỉ in ra console.
//
// Về transaction: truyền `client` vào khi muốn nhật ký sống/chết cùng thao tác
// (ví dụ huỷ đơn - rollback thì nhật ký cũng phải biến mất, nếu không sẽ có dòng
// "đã huỷ đơn" trong khi đơn vẫn còn). Không truyền thì ghi ngoài transaction.
const logActivity = async (
  { client = db, req },
  { action, entity_type, entity_id = null, entity_label = null, detail = null, branch_id = null }
) => {
  try {
    const user = req?.user || {};
    if (!user.shop_id) return;

    await client.query(
      `INSERT INTO activity_logs
         (shop_id, branch_id, user_id, user_name, user_role, action, entity_type, entity_id, entity_label, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        user.shop_id,
        branch_id ?? user.branch_id ?? null,
        user.id ?? null,
        // Tên hiển thị: JWT có thể chỉ mang email, chấp nhận được - cốt là đọc
        // nhật ký biết ngay là ai mà không phải tra bảng users.
        user.name || user.email || null,
        user.role || null,
        action,
        entity_type,
        entity_id,
        entity_label,
        detail ? JSON.stringify(detail) : null,
      ]
    );
  } catch (error) {
    console.error('[activityLog] Không ghi được nhật ký thao tác:', error.message);
  }
};

// So sánh bản ghi trước/sau và chỉ giữ lại những trường THẬT SỰ đổi.
//
// Ghi nguyên cả bản ghi cũ và mới sẽ khiến nhật ký phình to và không đọc nổi;
// điều người ta cần biết luôn là "trường nào đổi, từ gì sang gì".
const diffFields = (before, after, fields) => {
  const changes = {};
  for (const field of fields) {
    const oldValue = before?.[field];
    const newValue = after?.[field];
    // So sánh dạng chuỗi để 100 (number) và '100' (string từ Postgres numeric)
    // không bị coi là khác nhau.
    if (String(oldValue ?? '') !== String(newValue ?? '')) {
      changes[field] = { from: oldValue ?? null, to: newValue ?? null };
    }
  }
  return Object.keys(changes).length > 0 ? changes : null;
};

module.exports = { logActivity, diffFields };
