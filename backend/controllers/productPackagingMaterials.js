const db = require('../config/db');

// Verifies the variant belongs to this shop (via its product), returning nothing but
// throwing a 404-shaped error if not - mirrors the pattern used across recipe controllers.
const assertVariantInShop = async (product_variant_id, shop_id) => {
  const result = await db.query(
    `SELECT pv.id FROM product_variants pv
     JOIN products p ON p.id = pv.product_id
     WHERE pv.id = $1 AND p.shop_id = $2`,
    [product_variant_id, shop_id]
  );
  return result.rows.length > 0;
};

exports.getAllForVariant = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const { product_variant_id } = req.query;
    if (!product_variant_id) {
      return res.status(400).json({ error: 'product_variant_id là bắt buộc' });
    }
    if (!(await assertVariantInShop(product_variant_id, shop_id))) {
      return res.status(404).json({ error: 'Không tìm thấy biến thể sản phẩm' });
    }

    const result = await db.query(
      `SELECT ppm.*, pm.name AS packaging_material_name, pm.stock_quantity, pm.unit_id AS material_unit_id,
              mu.symbol AS material_unit_symbol, u.symbol AS unit_symbol
       FROM product_packaging_materials ppm
       JOIN packaging_materials pm ON pm.id = ppm.packaging_material_id
       LEFT JOIN units mu ON mu.id = pm.unit_id
       LEFT JOIN units u ON u.id = ppm.unit_id
       WHERE ppm.product_variant_id = $1
       ORDER BY ppm.id`,
      [product_variant_id]
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.create = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const { product_variant_id, packaging_material_id, quantity, unit_id, is_required } = req.body;

    if (!product_variant_id || !packaging_material_id || !unit_id) {
      return res.status(400).json({ error: 'Vui lòng chọn biến thể, vật tư và đơn vị' });
    }
    if (!quantity || Number(quantity) <= 0) {
      return res.status(400).json({ error: 'Số lượng phải lớn hơn 0' });
    }
    if (!(await assertVariantInShop(product_variant_id, shop_id))) {
      return res.status(404).json({ error: 'Không tìm thấy biến thể sản phẩm' });
    }
    const materialCheck = await db.query('SELECT id FROM packaging_materials WHERE id = $1 AND shop_id = $2', [packaging_material_id, shop_id]);
    if (materialCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Vật tư không tồn tại hoặc không thuộc cửa hàng của bạn' });
    }

    const result = await db.query(
      `INSERT INTO product_packaging_materials (product_variant_id, packaging_material_id, quantity, unit_id, is_required)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [product_variant_id, packaging_material_id, quantity, unit_id, is_required === undefined ? true : is_required]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Vật tư này đã được gắn với biến thể sản phẩm này rồi' });
    }
    next(error);
  }
};

exports.update = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const { id } = req.params;
    const { quantity, unit_id, is_required } = req.body;

    if (!quantity || Number(quantity) <= 0) {
      return res.status(400).json({ error: 'Số lượng phải lớn hơn 0' });
    }
    if (!unit_id) {
      return res.status(400).json({ error: 'Vui lòng chọn đơn vị' });
    }

    const existing = await db.query(
      `SELECT ppm.id FROM product_packaging_materials ppm
       JOIN product_variants pv ON pv.id = ppm.product_variant_id
       JOIN products p ON p.id = pv.product_id
       WHERE ppm.id = $1 AND p.shop_id = $2`,
      [id, shop_id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy dòng vật tư đi kèm' });
    }

    const result = await db.query(
      `UPDATE product_packaging_materials SET quantity = $1, unit_id = $2, is_required = $3 WHERE id = $4 RETURNING *`,
      [quantity, unit_id, is_required === undefined ? true : is_required, id]
    );
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.remove = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const { id } = req.params;

    const result = await db.query(
      `DELETE FROM product_packaging_materials ppm
       USING product_variants pv, products p
       WHERE ppm.id = $1 AND ppm.product_variant_id = pv.id AND pv.product_id = p.id AND p.shop_id = $2
       RETURNING ppm.id`,
      [id, shop_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy dòng vật tư đi kèm' });
    }
    res.json({ message: 'Đã xóa vật tư đi kèm sản phẩm' });
  } catch (error) {
    next(error);
  }
};
