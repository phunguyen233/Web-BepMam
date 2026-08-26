const db = require('../config/db');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');

exports.getAllCategories = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const query = `SELECT * FROM categories WHERE ${filters.join(' AND ')} ORDER BY id`;
    const result = await db.query(query, values);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getCategoryById = async (req, res, next) => {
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

    const query = `SELECT * FROM categories WHERE ${filters.join(' AND ')}`;
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy danh mục' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createCategory = async (req, res, next) => {
  try {
    const { name } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await resolveBranchForWrite(req);

    if (!name) {
      return res.status(400).json({ error: 'Tên là bắt buộc' });
    }

    const result = await db.query(
      'INSERT INTO categories (name, shop_id, branch_id) VALUES ($1, $2, $3) RETURNING *',
      [name, shop_id, branch_id]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updateCategory = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['id = $2', 'shop_id = $3'];
    const values = [name, id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const query = `UPDATE categories SET name = $1 WHERE ${filters.join(' AND ')} RETURNING *`;
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy danh mục' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deleteCategory = async (req, res, next) => {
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

    const query = `DELETE FROM categories WHERE ${filters.join(' AND ')} RETURNING id`;
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy danh mục' });
    }
    res.json({ message: 'Category deleted successfully' });
  } catch (error) {
    next(error);
  }
};
