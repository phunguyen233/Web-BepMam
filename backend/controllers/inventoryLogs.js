const db = require('../config/db');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');

exports.getAllInventoryLogs = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['il.shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`il.branch_id = $${values.length}`);
    }

    const result = await db.query(
      `SELECT il.*, i.name AS ingredient_name
       FROM inventory_logs il
       LEFT JOIN ingredients i ON il.ingredient_id = i.id
       WHERE ${filters.join(' AND ')}
       ORDER BY il.id`,
      values
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getInventoryLogById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['il.id = $1', 'il.shop_id = $2'];
    const values = [id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`il.branch_id = $${values.length}`);
    }

    const result = await db.query(
      `SELECT il.*, i.name AS ingredient_name
       FROM inventory_logs il
       LEFT JOIN ingredients i ON il.ingredient_id = i.id
       WHERE ${filters.join(' AND ')}`,
      values
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nhật ký kho' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createInventoryLog = async (req, res, next) => {
  try {
    const { ingredient_id, change_type, quantity, note } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await resolveBranchForWrite(req);

    if (!['import', 'export', 'adjust'].includes(change_type)) {
      return res.status(400).json({ error: 'change_type phải là import, export hoặc adjust' });
    }
    if (quantity === undefined || quantity === null || Number.isNaN(Number(quantity))) {
      return res.status(400).json({ error: 'Số lượng không hợp lệ' });
    }

    // Verify ingredient belongs to this shop
    const ingredientCheck = await db.query('SELECT id FROM ingredients WHERE id = $1 AND shop_id = $2', [ingredient_id, shop_id]);
    if (ingredientCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Nguyên liệu không tồn tại hoặc không thuộc cửa hàng của bạn' });
    }

    const result = await db.query(
      `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id, branch_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [ingredient_id, change_type, quantity, note, shop_id, branch_id]
    );

    // Every logged movement represents a real stock change: import/adjust add to stock,
    // export subtracts. 'adjust' quantity may be signed (+/-) to correct either direction.
    const stockDelta = change_type === 'export' ? -Math.abs(quantity) : Number(quantity);
    await db.query(
      'UPDATE ingredients SET stock_quantity = stock_quantity + $1 WHERE id = $2 AND shop_id = $3',
      [stockDelta, ingredient_id, shop_id]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updateInventoryLog = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { ingredient_id, change_type, quantity, note } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['id = $5', 'shop_id = $6'];
    const values = [ingredient_id, change_type, quantity, note, id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const result = await db.query(
      `UPDATE inventory_logs
       SET ingredient_id = $1, change_type = $2, quantity = $3, note = $4
       WHERE ${filters.join(' AND ')} RETURNING *`,
      values
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nhật ký kho' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deleteInventoryLog = async (req, res, next) => {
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

    const result = await db.query(`DELETE FROM inventory_logs WHERE ${filters.join(' AND ')} RETURNING id`, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nhật ký kho' });
    }
    res.json({ message: 'Inventory log deleted successfully' });
  } catch (error) {
    next(error);
  }
};
