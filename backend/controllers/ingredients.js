const db = require('../config/db');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');
const { logActivity } = require('../utils/activityLog');

exports.getAllIngredients = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['i.shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`i.branch_id = $${values.length}`);
    }

    const query = `SELECT i.*, u.name AS unit_name, u.symbol AS unit_symbol,
                   COALESCE(
                     NULLIF(i.avg_price, 0),
                     (SELECT SUM(ii.quantity * ii.import_price) / NULLIF(SUM(ii.quantity), 0)
                      FROM inventory_imports ii
                      WHERE ii.ingredient_id = i.id AND ii.shop_id = i.shop_id), 0
                   ) AS avg_price
                   FROM ingredients i
                   LEFT JOIN units u ON i.unit_id = u.id
                   WHERE ${filters.join(' AND ')}
                   ORDER BY i.id`;

    const result = await db.query(query, values);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getIngredientById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['i.id = $1', 'i.shop_id = $2'];
    const values = [id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`i.branch_id = $${values.length}`);
    }

    const query = `SELECT i.*, u.name AS unit_name, u.symbol AS unit_symbol
                   FROM ingredients i
                   LEFT JOIN units u ON i.unit_id = u.id
                   WHERE ${filters.join(' AND ')}`;

    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nguyên liệu' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createIngredient = async (req, res, next) => {
  try {
    const { name, unit_id, stock_quantity, avg_price, warning_threshold, note } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await resolveBranchForWrite(req);

    if (!name) {
      return res.status(400).json({ error: 'Tên là bắt buộc' });
    }

    const result = await db.query(
      'INSERT INTO ingredients (name, unit_id, stock_quantity, shop_id, avg_price, warning_threshold, note, branch_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
      [name, unit_id, stock_quantity || 0, shop_id, avg_price || 0, warning_threshold || 0, note || '', branch_id]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updateIngredient = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, unit_id, stock_quantity, avg_price, warning_threshold, note } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['id = $7', 'shop_id = $8'];
    const values = [name, unit_id, stock_quantity || 0, avg_price || 0, warning_threshold || 0, note || '', id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const query = `UPDATE ingredients SET name = $1, unit_id = $2, stock_quantity = $3, avg_price = $4, warning_threshold = $5, note = $6 WHERE ${filters.join(' AND ')} RETURNING *`;
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nguyên liệu' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deleteIngredient = async (req, res, next) => {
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

    const query = `DELETE FROM ingredients WHERE ${filters.join(' AND ')} RETURNING id, name, stock_quantity, branch_id`;
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nguyên liệu' });
    }

    const deleted = result.rows[0];
    await logActivity({ req }, {
      action: 'ingredient.delete',
      entity_type: 'ingredient',
      entity_id: deleted.id,
      entity_label: deleted.name,
      branch_id: deleted.branch_id,
      detail: { stock_quantity: deleted.stock_quantity },
    });

    res.json({ message: 'Ingredient deleted successfully' });
  } catch (error) {
    next(error);
  }
};
