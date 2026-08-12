const db = require('../config/db');

exports.getAllPackagingMaterials = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;

    const query = `SELECT pm.*, u.name AS unit_name, u.symbol AS unit_symbol
                   FROM packaging_materials pm
                   LEFT JOIN units u ON pm.unit_id = u.id
                   WHERE pm.shop_id = $1
                   ORDER BY pm.id`;

    const result = await db.query(query, [shop_id]);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getPackagingMaterialById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    const query = `SELECT pm.*, u.name AS unit_name, u.symbol AS unit_symbol
                   FROM packaging_materials pm
                   LEFT JOIN units u ON pm.unit_id = u.id
                   WHERE pm.id = $1 AND pm.shop_id = $2`;

    const result = await db.query(query, [id, shop_id]);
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

    if (!name) {
      return res.status(400).json({ error: 'Tên là bắt buộc' });
    }
    if (!unit_id) {
      return res.status(400).json({ error: 'Đơn vị là bắt buộc' });
    }

    const result = await db.query(
      'INSERT INTO packaging_materials (name, unit_id, stock_quantity, avg_price, shop_id) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [name, unit_id, stock_quantity || 0, avg_price || 0, shop_id]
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

    const query = 'UPDATE packaging_materials SET name = $1, unit_id = $2, stock_quantity = $3, avg_price = $4 WHERE id = $5 AND shop_id = $6 RETURNING *';
    const result = await db.query(query, [name, unit_id, stock_quantity || 0, avg_price || 0, id, shop_id]);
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

    const query = 'DELETE FROM packaging_materials WHERE id = $1 AND shop_id = $2 RETURNING id';
    const result = await db.query(query, [id, shop_id]);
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
