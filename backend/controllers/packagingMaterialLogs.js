const db = require('../config/db');

exports.getAllPackagingMaterialLogs = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const result = await db.query(
      `SELECT pml.*, pm.name AS packaging_material_name
       FROM packaging_material_logs pml
       LEFT JOIN packaging_materials pm ON pml.packaging_material_id = pm.id
       WHERE pml.shop_id = $1
       ORDER BY pml.id`,
      [shop_id]
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getPackagingMaterialLogById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const result = await db.query(
      `SELECT pml.*, pm.name AS packaging_material_name
       FROM packaging_material_logs pml
       LEFT JOIN packaging_materials pm ON pml.packaging_material_id = pm.id
       WHERE pml.id = $1 AND pml.shop_id = $2`,
      [id, shop_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nhật ký vật tư đóng gói' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createPackagingMaterialLog = async (req, res, next) => {
  try {
    const { packaging_material_id, change_type, quantity, note } = req.body;
    const shop_id = req.user.shop_id;

    if (!['import', 'export', 'adjust'].includes(change_type)) {
      return res.status(400).json({ error: 'change_type phải là import, export hoặc adjust' });
    }
    if (quantity === undefined || quantity === null || Number.isNaN(Number(quantity))) {
      return res.status(400).json({ error: 'Số lượng không hợp lệ' });
    }

    // Verify packaging material belongs to this shop
    const materialCheck = await db.query('SELECT id FROM packaging_materials WHERE id = $1 AND shop_id = $2', [packaging_material_id, shop_id]);
    if (materialCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Vật tư đóng gói không tồn tại hoặc không thuộc cửa hàng của bạn' });
    }

    const result = await db.query(
      `INSERT INTO packaging_material_logs (packaging_material_id, change_type, quantity, note, shop_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [packaging_material_id, change_type, quantity, note, shop_id]
    );

    // Every logged movement represents a real stock change: import/adjust add to stock,
    // export subtracts. 'adjust' quantity may be signed (+/-) to correct either direction.
    const stockDelta = change_type === 'export' ? -Math.abs(quantity) : Number(quantity);
    await db.query(
      'UPDATE packaging_materials SET stock_quantity = stock_quantity + $1 WHERE id = $2 AND shop_id = $3',
      [stockDelta, packaging_material_id, shop_id]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updatePackagingMaterialLog = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { packaging_material_id, change_type, quantity, note } = req.body;
    const shop_id = req.user.shop_id;

    const result = await db.query(
      `UPDATE packaging_material_logs
       SET packaging_material_id = $1, change_type = $2, quantity = $3, note = $4
       WHERE id = $5 AND shop_id = $6 RETURNING *`,
      [packaging_material_id, change_type, quantity, note, id, shop_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nhật ký vật tư đóng gói' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deletePackagingMaterialLog = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const result = await db.query('DELETE FROM packaging_material_logs WHERE id = $1 AND shop_id = $2 RETURNING id', [id, shop_id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nhật ký vật tư đóng gói' });
    }
    res.json({ message: 'Packaging material log deleted successfully' });
  } catch (error) {
    next(error);
  }
};
