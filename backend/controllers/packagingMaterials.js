const db = require('../config/db');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');

exports.getAllPackagingMaterials = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['pm.shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`pm.branch_id = $${values.length}`);
    }

    const query = `SELECT pm.*, u.name AS unit_name, u.symbol AS unit_symbol
                   FROM packaging_materials pm
                   LEFT JOIN units u ON pm.unit_id = u.id
                   WHERE ${filters.join(' AND ')}
                   ORDER BY pm.id`;

    const result = await db.query(query, values);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getPackagingMaterialById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['pm.id = $1', 'pm.shop_id = $2'];
    const values = [id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`pm.branch_id = $${values.length}`);
    }

    const query = `SELECT pm.*, u.name AS unit_name, u.symbol AS unit_symbol
                   FROM packaging_materials pm
                   LEFT JOIN units u ON pm.unit_id = u.id
                   WHERE ${filters.join(' AND ')}`;

    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy vật tư đóng gói' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createPackagingMaterial = async (req, res, next) => {
  try {
    const { name, unit_id, stock_quantity, avg_price } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await resolveBranchForWrite(req);

    if (!name) {
      return res.status(400).json({ error: 'Tên là bắt buộc' });
    }
    if (!unit_id) {
      return res.status(400).json({ error: 'Đơn vị là bắt buộc' });
    }

    const result = await db.query(
      'INSERT INTO packaging_materials (name, unit_id, stock_quantity, avg_price, shop_id, branch_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [name, unit_id, stock_quantity || 0, avg_price || 0, shop_id, branch_id]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updatePackagingMaterial = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, unit_id, stock_quantity, avg_price } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['id = $5', 'shop_id = $6'];
    const values = [name, unit_id, stock_quantity || 0, avg_price || 0, id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const query = `UPDATE packaging_materials SET name = $1, unit_id = $2, stock_quantity = $3, avg_price = $4 WHERE ${filters.join(' AND ')} RETURNING *`;
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy vật tư đóng gói' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deletePackagingMaterial = async (req, res, next) => {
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

    const query = `DELETE FROM packaging_materials WHERE ${filters.join(' AND ')} RETURNING id`;
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy vật tư đóng gói' });
    }
    res.json({ message: 'Packaging material deleted successfully' });
  } catch (error) {
    if (error.code === '23503') {
      return res.status(409).json({ error: 'Không thể xóa vì vật tư này đang được sử dụng ở nơi khác' });
    }
    next(error);
  }
};
