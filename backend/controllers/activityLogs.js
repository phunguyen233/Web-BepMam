const db = require('../config/db');
const { getEffectiveBranchId } = require('../utils/branchScope');
const { wantsPaging, parsePaging, withPaging, stripTotal } = require('../utils/pagination');

// Danh sách thao tác có thể lọc, kèm nhãn tiếng Việt. Để ở backend để giao diện
// không phải tự chép lại danh sách và lệch pha mỗi khi thêm loại thao tác mới.
const ACTION_LABELS = {
  'order.shipping': 'Xác nhận xử lý đơn (trừ kho)',
  'order.completed': 'Hoàn thành đơn',
  'order.cancelled': 'Hủy đơn',
  'order.update': 'Sửa đơn hàng',
  'order.delete': 'Xóa đơn hàng',
  'product.update': 'Sửa sản phẩm',
  'product.delete': 'Xóa sản phẩm',
  'ingredient.delete': 'Xóa nguyên liệu',
  'promotion.enable': 'Bật khuyến mại',
  'promotion.disable': 'Tắt khuyến mại',
  'staff.delete': 'Xóa nhân viên',
  'shop.regenerate_api_key': 'Tạo lại API key',
};

exports.getActionLabels = (req, res) => res.json(ACTION_LABELS);

exports.getActivityLogs = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const values = [shop_id];
    const filters = ['al.shop_id = $1'];
    const add = (value) => { values.push(value); return `$${values.length}`; };

    if (branch_id) filters.push(`al.branch_id = ${add(branch_id)}`);
    if (req.query.action) filters.push(`al.action = ${add(req.query.action)}`);
    if (req.query.user_id) filters.push(`al.user_id = ${add(Number(req.query.user_id))}`);
    if (req.query.entity_type) filters.push(`al.entity_type = ${add(req.query.entity_type)}`);
    if (req.query.from) filters.push(`al.created_at >= ${add(`${req.query.from} 00:00:00`)}::timestamptz`);
    if (req.query.to) filters.push(`al.created_at <= ${add(`${req.query.to} 23:59:59`)}::timestamptz`);

    const search = String(req.query.q || '').trim();
    if (search) {
      const term = add(`%${search}%`);
      filters.push(`(al.entity_label ILIKE ${term} OR al.user_name ILIKE ${term})`);
    }

    const paging = wantsPaging(req) ? parsePaging(req) : { page: 1, limit: 50, offset: 0 };

    const baseQuery = `
      SELECT al.*, b.name AS branch_name, COUNT(*) OVER()::INT AS total_count
      FROM activity_logs al
      LEFT JOIN branches b ON al.branch_id = b.id
      WHERE ${filters.join(' AND ')}
      ORDER BY al.created_at DESC, al.id DESC`;

    const { sql, values: queryValues } = withPaging(baseQuery, values, paging);
    const result = await db.query(sql, queryValues);
    const { total, rows } = stripTotal(result.rows);

    res.json({ data: rows, total, page: paging.page, limit: paging.limit, action_labels: ACTION_LABELS });
  } catch (error) {
    // Bảng chưa tồn tại nghĩa là migration chưa được chạy. Trả về danh sách rỗng
    // kèm lời nhắc, thay vì để trang quản trị vỡ với lỗi 500 khó hiểu.
    if (error.code === '42P01') {
      return res.json({
        data: [],
        total: 0,
        page: 1,
        limit: 50,
        action_labels: ACTION_LABELS,
        setup_required: 'Chưa tạo bảng nhật ký. Hãy chạy backend/migrations/add_activity_logs.sql trên database.',
      });
    }
    next(error);
  }
};
