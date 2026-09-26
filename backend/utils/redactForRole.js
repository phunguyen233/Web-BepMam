// Cắt bỏ số liệu tài chính khỏi dữ liệu trả về cho tài khoản nhân viên.
//
// Vì sao cắt ở SERVER chứ không chỉ ẩn trên giao diện: ẩn trên giao diện thì mở
// tab Network trong DevTools là đọc được toàn bộ - nghĩa là không hề riêng tư.
// Con số nào chủ quán không muốn nhân viên thấy thì phải không bao giờ rời khỏi
// máy chủ.
//
// Ranh giới đã chọn - giữ đúng thứ nhân viên cần để làm việc:
//   GIỮ  total_price      - nhân viên phải biết thu khách bao nhiêu tiền.
//   GIỮ  giá nhập nguyên liệu - họ là người trực tiếp nhập kho.
//   CẮT  profit           - lợi nhuận.
//   CẮT  total_cost       - giá vốn của đơn.
//   CẮT  total_expense    - chi phí vật tư của đơn.
//   CẮT  actual_shipping_fee - ghép với tổng tiền là suy ra được lãi lỗ.
//   CẮT  cost_price       - giá vốn sản phẩm; đặt cạnh giá bán là ra ngay biên
//                           lợi nhuận từng món.

const isStaff = (user) => user?.role === 'staff';

// Các trường tài chính trên một đơn hàng.
const ORDER_FINANCIAL_FIELDS = ['profit', 'total_cost', 'total_expense', 'actual_shipping_fee'];

// Các trường tài chính trên một dòng sản phẩm / dòng hàng trong đơn.
const PRODUCT_FINANCIAL_FIELDS = ['cost_price'];

const omit = (row, fields) => {
  if (!row || typeof row !== 'object') return row;
  const copy = { ...row };
  for (const field of fields) delete copy[field];
  return copy;
};

// Một đơn hàng, kèm cả order_items lồng bên trong (mỗi dòng cũng mang cost_price
// đã chốt lúc trừ kho - bỏ sót chỗ này là mọi việc che ở trên thành vô nghĩa).
const redactOrder = (order) => {
  const clean = omit(order, ORDER_FINANCIAL_FIELDS);
  if (Array.isArray(order?.order_items)) {
    clean.order_items = order.order_items.map((item) => omit(item, PRODUCT_FINANCIAL_FIELDS));
  }
  return clean;
};

/** Dùng cho một đơn hoặc một mảng đơn. Không phải nhân viên thì trả nguyên vẹn. */
const redactOrders = (user, payload) => {
  if (!isStaff(user)) return payload;
  return Array.isArray(payload) ? payload.map(redactOrder) : redactOrder(payload);
};

/** Dùng cho một sản phẩm hoặc một mảng sản phẩm. */
const redactProducts = (user, payload) => {
  if (!isStaff(user)) return payload;
  const clean = (product) => omit(product, PRODUCT_FINANCIAL_FIELDS);
  return Array.isArray(payload) ? payload.map(clean) : clean(payload);
};

module.exports = { isStaff, redactOrders, redactProducts };
