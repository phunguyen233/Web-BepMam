const db = require('../config/db');

exports.getAllVariants = async (req, res, next) => {
  try {
    const { product_id } = req.query;
    const shop_id = req.user.shop_id;

    const filters = ['p.shop_id = $1'];
    const values = [shop_id];

    if (product_id) {
      values.push(product_id);
      filters.push(`pv.product_id = $${values.length}`);
    }

    const query = `
      SELECT pv.*, p.name AS product_name
      FROM product_variants pv
      JOIN products p ON pv.product_id = p.id
      WHERE ${filters.join(' AND ')}
      ORDER BY pv.product_id, pv.volume_ml NULLS LAST, pv.id
    `;
    const result = await db.query(query, values);
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getVariantById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    const query = `
      SELECT pv.*, p.name AS product_name
      FROM product_variants pv
      JOIN products p ON pv.product_id = p.id
      WHERE pv.id = $1 AND p.shop_id = $2
    `;
    const result = await db.query(query, [id, shop_id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy biến thể sản phẩm' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createVariant = async (req, res, next) => {
  try {
    const { product_id, name, volume_ml, price, cost_price, is_active } = req.body;
    const shop_id = req.user.shop_id;

    if (!product_id || !name || price === undefined || price === null) {
      return res.status(400).json({ error: 'product_id, name và price là bắt buộc' });
    }

    const productCheck = await db.query('SELECT id FROM products WHERE id = $1 AND shop_id = $2', [product_id, shop_id]);
    if (productCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Sản phẩm không tồn tại hoặc không thuộc cửa hàng của bạn' });
    }

    const result = await db.query(
      `INSERT INTO product_variants (product_id, name, volume_ml, price, cost_price, is_active)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [product_id, name, volume_ml || null, price, cost_price || 0, is_active !== false]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Sản phẩm đã có biến thể với dung tích này' });
    }
    next(error);
  }
};

exports.updateVariant = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, volume_ml, price, cost_price, is_active } = req.body;
    const shop_id = req.user.shop_id;

    const ownershipCheck = await db.query(
      `SELECT pv.id FROM product_variants pv
       JOIN products p ON pv.product_id = p.id
       WHERE pv.id = $1 AND p.shop_id = $2`,
      [id, shop_id]
    );
    if (ownershipCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy biến thể sản phẩm' });
    }

    const result = await db.query(
      `UPDATE product_variants SET name = $1, volume_ml = $2, price = $3, cost_price = $4, is_active = $5
       WHERE id = $6 RETURNING *`,
      [name, volume_ml || null, price, cost_price || 0, is_active !== false, id]
    );
    res.json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Sản phẩm đã có biến thể với dung tích này' });
    }
    next(error);
  }
};

exports.toggleVariant = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    const result = await db.query(
      `UPDATE product_variants pv SET is_active = NOT pv.is_active
       FROM products p
       WHERE pv.id = $1 AND pv.product_id = p.id AND p.shop_id = $2
       RETURNING pv.*`,
      [id, shop_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy biến thể sản phẩm' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deleteVariant = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    const ownershipCheck = await db.query(
      `SELECT pv.id, pv.product_id FROM product_variants pv
       JOIN products p ON pv.product_id = p.id
       WHERE pv.id = $1 AND p.shop_id = $2`,
      [id, shop_id]
    );
    if (ownershipCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy biến thể sản phẩm' });
    }

    const siblingCount = await db.query(
      'SELECT COUNT(*) FROM product_variants WHERE product_id = $1',
      [ownershipCheck.rows[0].product_id]
    );
    if (Number(siblingCount.rows[0].count) <= 1) {
      return res.status(400).json({
        error: 'Sản phẩm phải có ít nhất 1 biến thể để có thể bán. Vui lòng thêm biến thể khác trước khi xóa biến thể này.',
      });
    }

    const result = await db.query('DELETE FROM product_variants WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy biến thể sản phẩm' });
    }
    res.json({ message: 'Variant deleted successfully' });
  } catch (error) {
    if (error.code === '23503') {
      return res.status(409).json({
        error: 'Không thể xóa biến thể này vì đã có đơn hàng sử dụng. Vui lòng ẩn biến thể thay vì xóa.',
      });
    }
    next(error);
  }
};
