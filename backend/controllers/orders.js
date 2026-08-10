const db = require('../config/db');
const { getIo } = require('../utils/socket');
const { allocateInventoryForOrderItem } = require('../utils/inventoryAllocation');

const getCustomerIdForUser = async (userId, shop_id) => {
  const result = await db.query(
    'SELECT id FROM customers WHERE user_id = $1 AND shop_id = $2 LIMIT 1',
    [userId, shop_id]
  );
  return result.rows.length > 0 ? result.rows[0].id : null;
};

exports.getAllOrders = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    let query;
    let values;

    if (req.user.role === 'customer') {
      const customerId = await getCustomerIdForUser(req.user.id, shop_id);
      if (!customerId) {
        return res.json([]);
      }
      query = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
               FROM orders o
               LEFT JOIN customers c ON o.customer_id = c.id
               WHERE o.shop_id = $1 AND o.customer_id = $2
               ORDER BY o.created_at DESC`;
      values = [shop_id, customerId];
    } else if (req.user.role === 'shop') {
      // Allow shop (API key) access only when a specific customer_id is provided
      const customerIdFromQuery = req.query.customer_id;
      if (!customerIdFromQuery) {
        return res.status(403).json({ error: 'customer_id query parameter required for API key access' });
      }
      query = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
               FROM orders o
               LEFT JOIN customers c ON o.customer_id = c.id
               WHERE o.shop_id = $1 AND o.customer_id = $2
               ORDER BY o.created_at DESC`;
      values = [shop_id, Number(customerIdFromQuery)];
    } else {
      query = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
               FROM orders o
               LEFT JOIN customers c ON o.customer_id = c.id
               WHERE o.shop_id = $1
               ORDER BY o.created_at DESC`;
      values = [shop_id];
    }

    const result = await db.query(query, values);
    // Fetch order_items for each order
    const ordersWithItems = await Promise.all(
      result.rows.map(async (order) => {
        const itemsResult = await db.query(
          `SELECT oi.*, p.name AS product_name, p.image_url AS product_image
           FROM order_items oi
           LEFT JOIN products p ON oi.product_id = p.id AND p.shop_id = $2
           WHERE oi.order_id = $1`,
          [order.id, shop_id]
        );
        return { ...order, order_items: itemsResult.rows };
      })
    );
    
    res.json(ordersWithItems);
  } catch (error) {
    next(error);
  }
};

exports.getOrderById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    let orderQuery;
    let orderValues;

    if (req.user.role === 'customer') {
      const customerId = await getCustomerIdForUser(req.user.id, shop_id);
      if (!customerId) {
        return res.status(404).json({ error: 'Order not found' });
      }
      orderQuery = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
                    FROM orders o
                    LEFT JOIN customers c ON o.customer_id = c.id
                    WHERE o.id = $1 AND o.shop_id = $2 AND o.customer_id = $3`;
      orderValues = [id, shop_id, customerId];
    } else if (req.user.role === 'shop') {
      // Allow API key access when customer_id query param is provided
      const customerIdFromQuery = req.query.customer_id;
      if (!customerIdFromQuery) {
        return res.status(403).json({ error: 'customer_id query parameter required for API key access' });
      }
      orderQuery = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
                    FROM orders o
                    LEFT JOIN customers c ON o.customer_id = c.id
                    WHERE o.id = $1 AND o.shop_id = $2 AND o.customer_id = $3`;
      orderValues = [id, shop_id, Number(customerIdFromQuery)];
    } else {
      orderQuery = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
                    FROM orders o
                    LEFT JOIN customers c ON o.customer_id = c.id
                    WHERE o.id = $1 AND o.shop_id = $2`;
      orderValues = [id, shop_id];
    }

    const orderResult = await db.query(orderQuery, orderValues);
    if (orderResult.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    const itemsResult = await db.query(
      `SELECT oi.*, p.name AS product_name, p.image_url AS product_image, pv.name AS variant_name
       FROM order_items oi
       LEFT JOIN products p ON oi.product_id = p.id AND p.shop_id = $2
       LEFT JOIN product_variants pv ON oi.product_variant_id = pv.id
       WHERE oi.order_id = $1`,
      [id, shop_id]
    );
    res.json({ ...orderResult.rows[0], order_items: itemsResult.rows });
  } catch (error) {
    next(error);
  }
};

exports.createOrder = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { customer_id, shipping_address, total_price, status, order_items, items, delivery_time } = req.body;
    const shop_id = req.user.shop_id;

    // Validate required fields
    if (!shipping_address) {
      return res.status(400).json({ error: 'Địa chỉ giao hàng là bắt buộc' });
    }
    if (!total_price || total_price < 0) {
      return res.status(400).json({ error: 'Tổng tiền không hợp lệ' });
    }

    // Generate order_code
    const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(order_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
                       FROM orders WHERE shop_id = $1 AND order_code LIKE 'DH%'`;
    const codeResult = await client.query(codeQuery, [shop_id]);
    const nextNumber = codeResult.rows[0].next_number;
    const order_code = 'DH' + nextNumber.toString();

    // Use transaction to create order and order items
    await client.query('BEGIN');

    // Handle customer_id - use null if not provided or invalid
    const validCustomerId = customer_id && !isNaN(customer_id) ? customer_id : null;

    // Handle delivery_time - use null if not provided
    const validDeliveryTime = delivery_time || null;

    const orderResult = await client.query(
      'INSERT INTO orders (customer_id, shipping_address, total_price, status, shop_id, order_code, delivery_time) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
      [validCustomerId, shipping_address, total_price || 0, status || 'pending', shop_id, order_code, validDeliveryTime]
    );
    const newOrder = orderResult.rows[0];

    // Insert order items (support both 'order_items' and 'items' field names)
    // Each item's inventory (packaging bags first FIFO, then raw ingredients via recipe
    // for any shortfall) is allocated right here at creation time, and its cost is frozen.
    const orderItemsToInsert = order_items || items || [];
    const insertedItems = [];
    if (orderItemsToInsert.length > 0) {
      for (const item of orderItemsToInsert) {
        const productVariantId = item.product_variant_id || item.ma_bien_the;
        if (!productVariantId) {
          throw Object.assign(new Error('Vui lòng chọn biến thể sản phẩm cho từng món trong đơn hàng'), { status: 400 });
        }
        const quantity = item.quantity || item.so_luong;

        const { cost_price } = await allocateInventoryForOrderItem(client, {
          product_variant_id: productVariantId,
          quantity,
          shop_id,
          order_id: newOrder.id,
          order_code,
        });

        const itemResult = await client.query(
          'INSERT INTO order_items (order_id, product_id, product_variant_id, quantity, price, cost_price) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
          [newOrder.id, item.product_id || item.ma_san_pham, productVariantId, quantity, item.price || item.don_gia, cost_price]
        );
        insertedItems.push(itemResult.rows[0]);
      }
    }

    await client.query('COMMIT');
    const io = getIo();
    if (io) {
      io.emit('new-order', { ...newOrder, order_items: insertedItems });
    }
    res.status(201).json({ ...newOrder, order_items: insertedItems });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Create order error:', error);
    if (error.insufficient) {
      return res.status(error.status || 400).json({ error: error.message, insufficient: error.insufficient });
    }
    next(error);
  } finally {
    client.release();
  }
};

exports.updateOrder = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { customer_id, shipping_address, total_price, status, order_code, delivery_time } = req.body;
    const shop_id = req.user.shop_id;

    const query = 'UPDATE orders SET customer_id = $1, shipping_address = $2, total_price = $3, status = $4, order_code = $5, delivery_time = $6 WHERE id = $7 AND shop_id = $8 RETURNING *';
    const result = await db.query(query, [customer_id, shipping_address, total_price, status, order_code, delivery_time || null, id, shop_id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deleteOrder = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    const query = 'DELETE FROM orders WHERE id = $1 AND shop_id = $2 RETURNING id';
    const result = await db.query(query, [id, shop_id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json({ message: 'Order deleted successfully' });
  } catch (error) {
    next(error);
  }
};

// Reverses whatever allocateInventoryForOrderItem deducted for this order at creation time:
// restores packaging batch remaining_quantity (via packaging_logs it wrote) and raw ingredient
// stock_quantity (found by the exact note it wrote, since inventory_logs has no order_id column).
const reverseInventoryForOrder = async (client, orderId, shop_id, orderCode) => {
  const batchDeductions = await client.query(
    `SELECT packaging_batch_id, SUM(quantity) AS total_quantity
     FROM packaging_logs
     WHERE order_id = $1 AND change_type = 'export'
     GROUP BY packaging_batch_id`,
    [orderId]
  );
  for (const row of batchDeductions.rows) {
    await client.query(
      'UPDATE packaging_batches SET remaining_quantity = remaining_quantity + $1 WHERE id = $2',
      [row.total_quantity, row.packaging_batch_id]
    );
    await client.query(
      `INSERT INTO packaging_logs (packaging_batch_id, order_id, change_type, quantity, note, shop_id)
       VALUES ($1, $2, 'return', $3, $4, $5)`,
      [row.packaging_batch_id, orderId, row.total_quantity, `Hoàn túi do hủy đơn ${orderCode}`, shop_id]
    );
  }

  const ingredientNote = `Trừ kho do đơn hàng ${orderCode}`;
  const rawDeductions = await client.query(
    `SELECT ingredient_id, SUM(quantity) AS total_quantity
     FROM inventory_logs
     WHERE shop_id = $1 AND change_type = 'export' AND note = $2
     GROUP BY ingredient_id`,
    [shop_id, ingredientNote]
  );
  for (const row of rawDeductions.rows) {
    await client.query(
      'UPDATE ingredients SET stock_quantity = stock_quantity + $1 WHERE id = $2 AND shop_id = $3',
      [row.total_quantity, row.ingredient_id, shop_id]
    );
    await client.query(
      `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id)
       VALUES ($1, 'adjust', $2, $3, $4)`,
      [row.ingredient_id, row.total_quantity, `Hoàn kho do hủy đơn ${orderCode}`, shop_id]
    );
  }
};

exports.updateOrderStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { trang_thai } = req.body;
    const shop_id = req.user.shop_id;

    // Verify order belongs to this shop
    const orderCheck = await db.query('SELECT status, order_code FROM orders WHERE id = $1 AND shop_id = $2', [id, shop_id]);
    if (orderCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const currentStatus = orderCheck.rows[0].status;
    const orderCode = orderCheck.rows[0].order_code || id;

    // Validate status transition
    const allowedTransitions = {
      pending: ['completed', 'cancelled'],
      completed: [],
      cancelled: []
    };

    if (currentStatus === 'cancelled' || currentStatus === 'completed') {
      return res.status(400).json({ message: 'Đơn hàng ở trạng thái này không được chỉnh trạng thái.' });
    }

    const allowed = allowedTransitions[currentStatus] || [];
    if (!allowed.includes(trang_thai)) {
      return res.status(400).json({ message: `Không được phép chuyển trạng thái từ "${currentStatus}" sang "${trang_thai}"` });
    }

    // Inventory was already deducted (packaging bags / raw ingredients) when the order was
    // created, so 'completed' only recognizes revenue; 'cancelled' reverses that deduction.
    if (trang_thai === 'completed' || trang_thai === 'cancelled') {
      const client = await db.pool.connect();
      try {
        await client.query('BEGIN');

        if (trang_thai === 'completed') {
          const orderRow = await client.query('SELECT customer_id, total_price FROM orders WHERE id = $1 AND shop_id = $2', [id, shop_id]);
          const { customer_id, total_price } = orderRow.rows[0];
          if (customer_id) {
            await client.query('UPDATE customers SET total_spent = total_spent + $1 WHERE id = $2', [total_price, customer_id]);
          }
        } else {
          await reverseInventoryForOrder(client, id, shop_id, orderCode);
        }

        const result = await client.query(
          'UPDATE orders SET status = $1 WHERE id = $2 AND shop_id = $3 RETURNING *',
          [trang_thai, id, shop_id]
        );

        await client.query('COMMIT');
        return res.json({ message: 'Cập nhật trạng thái thành công', order: result.rows[0] });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }

    const result = await db.query(
      'UPDATE orders SET status = $1 WHERE id = $2 AND shop_id = $3 RETURNING *',
      [trang_thai, id, shop_id]
    );

    res.json({ message: 'Cập nhật trạng thái thành công', order: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

exports.processOrder = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    const orderCheck = await db.query('SELECT status, order_code, customer_id, total_price FROM orders WHERE id = $1 AND shop_id = $2', [id, shop_id]);
    if (orderCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const { status: currentStatus, customer_id, total_price } = orderCheck.rows[0];
    if (currentStatus === 'cancelled' || currentStatus === 'completed') {
      return res.status(400).json({ message: 'Đơn hàng ở trạng thái này không được xử lý thêm.' });
    }

    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');

      // Inventory was already deducted at order creation - just recognize revenue and complete.
      if (customer_id) {
        await client.query('UPDATE customers SET total_spent = total_spent + $1 WHERE id = $2', [total_price, customer_id]);
      }

      const result = await client.query(
        'UPDATE orders SET status = $1 WHERE id = $2 AND shop_id = $3 RETURNING *',
        ['completed', id, shop_id]
      );

      await client.query('COMMIT');
      res.json({ message: 'Order processed and inventory updated', order: result.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    next(error);
  }
};
