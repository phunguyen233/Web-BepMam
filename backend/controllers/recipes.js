const db = require('../config/db');

exports.getAllRecipes = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const result = await db.query(
      `SELECT r.*, p.name AS product_name, pv.name AS variant_name, pv.quantity, pv.unit_id, u.symbol AS unit_symbol
       FROM recipes r
       JOIN product_variants pv ON r.product_variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       LEFT JOIN units u ON u.id = pv.unit_id
       WHERE p.shop_id = $1
       ORDER BY r.id`,
      [shop_id]
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getRecipeById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const result = await db.query(
      `SELECT r.*, p.name AS product_name, pv.name AS variant_name, pv.quantity, pv.unit_id, u.symbol AS unit_symbol
       FROM recipes r
       JOIN product_variants pv ON r.product_variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       LEFT JOIN units u ON u.id = pv.unit_id
       WHERE r.id = $1 AND p.shop_id = $2`,
      [id, shop_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy công thức' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createRecipe = async (req, res, next) => {
  try {
    const { product_variant_id } = req.body;
    const shop_id = req.user.shop_id;

    // Verify variant belongs to this shop
    const variantCheck = await db.query(
      `SELECT pv.id FROM product_variants pv
       JOIN products p ON pv.product_id = p.id
       WHERE pv.id = $1 AND p.shop_id = $2`,
      [product_variant_id, shop_id]
    );
    if (variantCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Biến thể sản phẩm không tồn tại hoặc không thuộc cửa hàng của bạn' });
    }

    const result = await db.query('INSERT INTO recipes (product_variant_id) VALUES ($1) RETURNING *', [product_variant_id]);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Biến thể này đã có công thức' });
    }
    next(error);
  }
};

exports.updateRecipe = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { product_variant_id } = req.body;
    const shop_id = req.user.shop_id;

    // Verify recipe belongs to this shop
    const recipeCheck = await db.query(
      `SELECT r.id FROM recipes r
       JOIN product_variants pv ON r.product_variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       WHERE r.id = $1 AND p.shop_id = $2`,
      [id, shop_id]
    );
    if (recipeCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy công thức' });
    }

    const result = await db.query('UPDATE recipes SET product_variant_id = $1 WHERE id = $2 RETURNING *', [product_variant_id, id]);
    res.json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Biến thể này đã có công thức' });
    }
    next(error);
  }
};

exports.deleteRecipe = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    // Verify recipe belongs to this shop
    const recipeCheck = await db.query(
      `SELECT r.id FROM recipes r
       JOIN product_variants pv ON r.product_variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       WHERE r.id = $1 AND p.shop_id = $2`,
      [id, shop_id]
    );
    if (recipeCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy công thức' });
    }

    const result = await db.query('DELETE FROM recipes WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy công thức' });
    }
    res.json({ message: 'Recipe deleted successfully' });
  } catch (error) {
    next(error);
  }
};
