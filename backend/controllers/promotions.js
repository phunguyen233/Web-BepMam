const db = require('../config/db');
const { logActivity } = require('../utils/activityLog');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');

exports.getAllPromotions = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const result = await db.query(
      `SELECT * FROM promotions WHERE ${filters.join(' AND ')} ORDER BY created_at DESC`,
      values
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getPromotionById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['id = $1', 'shop_id = $2'];
    const values = [id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const result = await db.query(`SELECT * FROM promotions WHERE ${filters.join(' AND ')}`, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy khuyến mại' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

const validatePromotionInput = (body) => {
  const { code, name, discount_type, discount_value, start_at, end_at } = body;
  if (!code || !String(code).trim()) {
    return 'Mã khuyến mại là bắt buộc';
  }
  if (!name || !String(name).trim()) {
    return 'Tên khuyến mại là bắt buộc';
  }
  if (discount_type !== 'percentage' && discount_type !== 'fixed') {
    return 'Loại giảm giá không hợp lệ';
  }
  if (discount_value === undefined || discount_value === null || Number(discount_value) <= 0) {
    return 'Giá trị giảm giá phải lớn hơn 0';
  }
  if (discount_type === 'percentage' && Number(discount_value) > 100) {
    return 'Phần trăm giảm giá không được vượt quá 100%';
  }
  if (!start_at || !end_at) {
    return 'Ngày bắt đầu và kết thúc là bắt buộc';
  }
  if (new Date(end_at) <= new Date(start_at)) {
    return 'Ngày kết thúc phải sau ngày bắt đầu';
  }
  return null;
};

exports.createPromotion = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await resolveBranchForWrite(req);
    const {
      code, name, description, discount_type, discount_value,
      max_discount_amount, min_order_amount, usage_limit, start_at, end_at, is_active,
    } = req.body;

    const validationError = validatePromotionInput(req.body);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const result = await db.query(
      `INSERT INTO promotions
        (code, name, description, discount_type, discount_value, max_discount_amount,
         min_order_amount, usage_limit, start_at, end_at, is_active, shop_id, branch_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [
        String(code).trim(), name, description || null, discount_type, discount_value,
        discount_type === 'percentage' ? (max_discount_amount || null) : null,
        min_order_amount || 0, usage_limit || null, start_at, end_at,
        is_active === undefined ? true : is_active, shop_id, branch_id,
      ]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Mã khuyến mại này đã tồn tại' });
    }
    next(error);
  }
};

exports.updatePromotion = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);
    const {
      code, name, description, discount_type, discount_value,
      max_discount_amount, min_order_amount, usage_limit, start_at, end_at, is_active,
    } = req.body;

    const existingFilters = ['id = $1', 'shop_id = $2'];
    const existingValues = [id, shop_id];
    if (branch_id) {
      existingValues.push(branch_id);
      existingFilters.push(`branch_id = $${existingValues.length}`);
    }
    const existing = await db.query(`SELECT * FROM promotions WHERE ${existingFilters.join(' AND ')}`, existingValues);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy khuyến mại' });
    }
    const current = existing.rows[0];

    const validationError = validatePromotionInput(req.body);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    if (current.used_count > 0 && String(code).trim() !== current.code) {
      return res.status(400).json({ error: 'Không thể đổi mã khuyến mại đã được sử dụng' });
    }

    const result = await db.query(
      `UPDATE promotions SET
        code = $1, name = $2, description = $3, discount_type = $4, discount_value = $5,
        max_discount_amount = $6, min_order_amount = $7, usage_limit = $8,
        start_at = $9, end_at = $10, is_active = $11
       WHERE id = $12 AND shop_id = $13 RETURNING *`,
      [
        String(code).trim(), name, description || null, discount_type, discount_value,
        discount_type === 'percentage' ? (max_discount_amount || null) : null,
        min_order_amount || 0, usage_limit || null, start_at, end_at,
        is_active === undefined ? current.is_active : is_active, id, shop_id,
      ]
    );
    res.json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Mã khuyến mại này đã tồn tại' });
    }
    next(error);
  }
};

exports.togglePromotion = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['id = $1', 'shop_id = $2'];
    const values = [id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const result = await db.query(
      `UPDATE promotions SET is_active = NOT is_active WHERE ${filters.join(' AND ')} RETURNING *`,
      values
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy khuyến mại' });
    }

    const promo = result.rows[0];
    await logActivity({ req }, {
      action: promo.is_active ? 'promotion.enable' : 'promotion.disable',
      entity_type: 'promotion',
      entity_id: promo.id,
      entity_label: promo.code,
      branch_id: promo.branch_id,
      detail: { is_active: promo.is_active },
    });

    res.json(promo);
  } catch (error) {
    next(error);
  }
};

// Read-only pre-check used by the order form to show the discount before submitting.
exports.validatePromotionCode = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const { code, subtotal } = req.query;
    if (!code) {
      return res.status(400).json({ error: 'Vui lòng nhập mã khuyến mại' });
    }
    const { validateAndApplyPromotion } = require('../utils/promotions');
    const applied = await validateAndApplyPromotion(db, { code, shop_id, subtotal: Number(subtotal) || 0 });
    res.json(applied);
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    next(error);
  }
};
