const db = require('../config/db');

exports.getAllOrderItems = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const result = await db.query(
      `SELECT oi.*, p.name AS product_name, pv.name AS variant_name, o.customer_id AS order_customer_id
       FROM order_items oi
       LEFT JOIN products p ON oi.product_id = p.id
       LEFT JOIN product_variants pv ON oi.product_variant_id = pv.id
       LEFT JOIN orders o ON oi.order_id = o.id
       WHERE o.shop_id = $1
       ORDER BY oi.id`,
      [shop_id]
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getOrderItemById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `SELECT oi.*, p.name AS product_name, pv.name AS variant_name
       FROM order_items oi
       LEFT JOIN products p ON oi.product_id = p.id
       LEFT JOIN product_variants pv ON oi.product_variant_id = pv.id
       WHERE oi.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm trong đơn hàng' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createOrderItem = async (req, res, next) => {
  try {
    const { order_id, product_id, product_variant_id, quantity, price } = req.body;
    if (!product_variant_id) {
      return res.status(400).json({ error: 'product_variant_id là bắt buộc' });
    }
    const result = await db.query(
      'INSERT INTO order_items (order_id, product_id, product_variant_id, quantity, price) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [order_id, product_id, product_variant_id, quantity, price]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updateOrderItem = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { order_id, product_id, product_variant_id, quantity, price } = req.body;
    const result = await db.query(
      'UPDATE order_items SET order_id = $1, product_id = $2, product_variant_id = $3, quantity = $4, price = $5 WHERE id = $6 RETURNING *',
      [order_id, product_id, product_variant_id, quantity, price, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm trong đơn hàng' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deleteOrderItem = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await db.query('DELETE FROM order_items WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm trong đơn hàng' });
    }
    res.json({ message: 'Order item deleted successfully' });
  } catch (error) {
    next(error);
  }
};
