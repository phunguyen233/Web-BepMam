const db = require('../config/db');
const { getIo } = require('../utils/socket');
const { allocateInventoryForOrderItem } = require('../utils/inventoryAllocation');
const { priceOrderItems } = require('../utils/orderPricing');
const { validateAndApplyPromotion } = require('../utils/promotions');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');
const { logActivity } = require('../utils/activityLog');
const { sendToShop } = require('../utils/webPush');
const { redactOrders } = require('../utils/redactForRole');

const getCustomerIdForUser = async (userId, shop_id) => {
  const result = await db.query(
    'SELECT id FROM customers WHERE user_id = $1 AND shop_id = $2 LIMIT 1',
    [userId, shop_id]
  );
  return result.rows.length > 0 ? result.rows[0].id : null;
};

// Gắn order_items cho một loạt đơn bằng ĐÚNG MỘT truy vấn.
//
// Bản cũ chạy một truy vấn riêng cho từng đơn: 500 đơn = 501 lượt đi-về database,
// lại còn bắn song song hết qua Promise.all nên dễ cạn connection pool của gói
// Postgres miễn phí. Giờ lấy hết một lần rồi gom lại bằng JavaScript.
const attachOrderItems = async (orders, shop_id) => {
  if (orders.length === 0) return orders;

  const orderIds = orders.map((order) => order.id);
  const itemsResult = await db.query(
    `SELECT oi.*, p.name AS product_name, p.image_url AS product_image
     FROM order_items oi
     LEFT JOIN products p ON oi.product_id = p.id AND p.shop_id = $2
     WHERE oi.order_id = ANY($1::int[])`,
    [orderIds, shop_id]
  );

  const itemsByOrder = new Map();
  for (const item of itemsResult.rows) {
    if (!itemsByOrder.has(item.order_id)) itemsByOrder.set(item.order_id, []);
    itemsByOrder.get(item.order_id).push(item);
  }

  return orders.map((order) => ({ ...order, order_items: itemsByOrder.get(order.id) || [] }));
};

// Phân trang/lọc phía server cho bảng Đơn hàng của trang quản trị.
//
// Bật theo kiểu "chọn dùng": chỉ khi client gửi ?page=... mới trả về dạng
// { data, total, ... }. Không có tham số đó thì hành vi giữ nguyên như cũ (một
// mảng đơn thuần) - shop-frontend và mọi đoạn mã sẵn có vẫn chạy y nguyên.
const PAGE_SIZE_MAX = 100;

const getPagedOrders = async (req, res) => {
  const shop_id = req.user.shop_id;
  const branch_id = await getEffectiveBranchId(req);

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(PAGE_SIZE_MAX, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const search = String(req.query.q || '').trim();
  const status = req.query.status && req.query.status !== 'all'
    ? String(req.query.status).toLowerCase()
    : null;

  // Hai truy vấn (danh sách và số liệu tổng) dùng bộ điều kiện gần giống nhau
  // nhưng KHÔNG giống hệt, nên mỗi truy vấn phải tự dựng mảng tham số của mình.
  // Dùng chung một mảng rồi cắt bớt mệnh đề sẽ để lại tham số thừa, và Postgres
  // báo lỗi ngay khi số tham số truyền vào nhiều hơn số placeholder trong câu.
  const buildScope = ({ includeStatus }) => {
    const values = [shop_id];
    const add = (value) => { values.push(value); return `$${values.length}`; };
    const filters = ['o.shop_id = $1'];

    if (branch_id) filters.push(`o.branch_id = ${add(branch_id)}`);
    if (includeStatus && status) filters.push(`lower(o.status) = ${add(status)}`);

    // Lọc theo THỜI GIAN NHẬN HÀNG (delivery_time), khớp với ý nghĩa bộ lọc trên
    // giao diện: nhân viên quan tâm đơn phải giao lúc nào, không phải đơn được
    // đặt lúc nào. Đơn chưa hẹn giờ giao nằm ngoài kết quả khi có chọn khoảng ngày.
    if (req.query.from) filters.push(`o.delivery_time >= ${add(`${req.query.from} 00:00:00`)}::timestamp`);
    if (req.query.to) filters.push(`o.delivery_time <= ${add(`${req.query.to} 23:59:59`)}::timestamp`);

    if (search) {
      const term = add(`%${search}%`);
      filters.push(`(o.order_code ILIKE ${term} OR c.name ILIKE ${term} OR c.phone ILIKE ${term}
        OR EXISTS (SELECT 1 FROM order_items oi JOIN products p ON oi.product_id = p.id
                   WHERE oi.order_id = o.id AND p.name ILIKE ${term}))`);
    }

    return { where: filters.join(' AND '), values, add };
  };

  const list = buildScope({ includeStatus: true });
  const listQuery = `
    SELECT o.*, c.name AS customer_name, c.phone AS customer_phone, COUNT(*) OVER()::INT AS total_count
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    WHERE ${list.where}
    ORDER BY o.created_at DESC
    LIMIT ${list.add(limit)} OFFSET ${list.add(offset)}`;

  // Số liệu tổng KHÔNG bị giới hạn bởi phân trang (nếu không thì các thẻ thống kê
  // chỉ đếm 20 đơn của trang hiện tại) và cố ý bỏ qua bộ lọc trạng thái - chọn
  // "Chờ xác nhận" vẫn phải thấy được bức tranh chung của cả 4 trạng thái.
  const summary = buildScope({ includeStatus: false });
  const summaryQuery = `
    SELECT
      COUNT(*)::INT AS total,
      COUNT(*) FILTER (WHERE lower(o.status) = 'pending')::INT AS pending,
      COUNT(*) FILTER (WHERE lower(o.status) = 'shipping')::INT AS shipping,
      COUNT(*) FILTER (WHERE lower(o.status) = 'completed')::INT AS completed,
      COUNT(*) FILTER (WHERE lower(o.status) IN ('cancelled', 'canceled'))::INT AS cancelled,
      COALESCE(SUM(o.total_price) FILTER (WHERE lower(o.status) = 'completed'), 0)::numeric AS revenue
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    WHERE ${summary.where}`;

  const [listResult, summaryResult] = await Promise.all([
    db.query(listQuery, list.values),
    db.query(summaryQuery, summary.values),
  ]);

  const total = listResult.rows[0]?.total_count ?? 0;
  const rows = listResult.rows.map(({ total_count, ...order }) => order);

  res.json({
    data: redactOrders(req.user, await attachOrderItems(rows, shop_id)),
    total,
    page,
    limit,
    summary: summaryResult.rows[0],
  });
};

exports.getAllOrders = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    let query;
    let values;

    // Nhân viên/chủ quán xem bảng đơn hàng có phân trang; khách và storefront
    // (API key) vẫn đi nhánh cũ vì họ chỉ lấy đơn của đúng một khách.
    const wantsPaging = req.query.page !== undefined
      && req.user.role !== 'customer' && req.user.role !== 'shop';
    if (wantsPaging) {
      return await getPagedOrders(req, res);
    }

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
        return res.status(403).json({ error: 'Cần có tham số customer_id để truy cập bằng API key' });
      }
      query = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
               FROM orders o
               LEFT JOIN customers c ON o.customer_id = c.id
               WHERE o.shop_id = $1 AND o.customer_id = $2
               ORDER BY o.created_at DESC`;
      values = [shop_id, Number(customerIdFromQuery)];
    } else {
      const branch_id = await getEffectiveBranchId(req);
      const filters = ['o.shop_id = $1'];
      values = [shop_id];
      if (branch_id) {
        values.push(branch_id);
        filters.push(`o.branch_id = $${values.length}`);
      }
      query = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
               FROM orders o
               LEFT JOIN customers c ON o.customer_id = c.id
               WHERE ${filters.join(' AND ')}
               ORDER BY o.created_at DESC`;
    }

    const result = await db.query(query, values);
    res.json(redactOrders(req.user, await attachOrderItems(result.rows, shop_id)));
  } catch (error) {
    next(error);
  }
};

exports.searchOrders = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const q = String(req.query.q || '').trim();
    if (!q) {
      return exports.getAllOrders(req, res, next);
    }
    const like = `%${q}%`;

    // Mirror getAllOrders' role-based scoping - a customer must only be able to search
    // their own orders, and API-key ("shop") access still needs an explicit customer_id.
    let scopeClause = '';
    let scopeValues = [shop_id, like];
    if (req.user.role === 'customer') {
      const customerId = await getCustomerIdForUser(req.user.id, shop_id);
      if (!customerId) {
        return res.json([]);
      }
      scopeClause = 'AND o.customer_id = $3';
      scopeValues.push(customerId);
    } else if (req.user.role === 'shop') {
      const customerIdFromQuery = req.query.customer_id;
      if (!customerIdFromQuery) {
        return res.status(403).json({ error: 'Cần có tham số customer_id để truy cập bằng API key' });
      }
      scopeClause = 'AND o.customer_id = $3';
      scopeValues.push(Number(customerIdFromQuery));
    } else {
      const branch_id = await getEffectiveBranchId(req);
      if (branch_id) {
        scopeClause = 'AND o.branch_id = $3';
        scopeValues.push(branch_id);
      }
    }

    const result = await db.query(
      `SELECT DISTINCT o.*, c.name AS customer_name, c.phone AS customer_phone
       FROM orders o
       LEFT JOIN customers c ON o.customer_id = c.id
       LEFT JOIN order_items oi ON oi.order_id = o.id
       LEFT JOIN products p ON oi.product_id = p.id
       WHERE o.shop_id = $1
         AND (o.order_code ILIKE $2 OR c.name ILIKE $2 OR c.phone ILIKE $2 OR p.name ILIKE $2)
         ${scopeClause}
       ORDER BY o.created_at DESC`,
      scopeValues
    );

    res.json(redactOrders(req.user, await attachOrderItems(result.rows, shop_id)));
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
        return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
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
        return res.status(403).json({ error: 'Cần có tham số customer_id để truy cập bằng API key' });
      }
      orderQuery = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
                    FROM orders o
                    LEFT JOIN customers c ON o.customer_id = c.id
                    WHERE o.id = $1 AND o.shop_id = $2 AND o.customer_id = $3`;
      orderValues = [id, shop_id, Number(customerIdFromQuery)];
    } else {
      const branch_id = await getEffectiveBranchId(req);
      const filters = ['o.id = $1', 'o.shop_id = $2'];
      orderValues = [id, shop_id];
      if (branch_id) {
        orderValues.push(branch_id);
        filters.push(`o.branch_id = $${orderValues.length}`);
      }
      orderQuery = `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
                    FROM orders o
                    LEFT JOIN customers c ON o.customer_id = c.id
                    WHERE ${filters.join(' AND ')}`;
    }

    const orderResult = await db.query(orderQuery, orderValues);
    if (orderResult.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
    }
    const itemsResult = await db.query(
      `SELECT oi.*, p.name AS product_name, p.image_url AS product_image, pv.name AS variant_name
       FROM order_items oi
       LEFT JOIN products p ON oi.product_id = p.id AND p.shop_id = $2
       LEFT JOIN product_variants pv ON oi.product_variant_id = pv.id
       WHERE oi.order_id = $1`,
      [id, shop_id]
    );
    res.json(redactOrders(req.user, { ...orderResult.rows[0], order_items: itemsResult.rows }));
  } catch (error) {
    next(error);
  }
};

exports.createOrder = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { customer_id, shipping_address, promotion_code, shipping_fee, delivery_time, order_items, items } = req.body;
    const shop_id = req.user.shop_id;

    if (!shipping_address) {
      return res.status(400).json({ error: 'Địa chỉ giao hàng là bắt buộc' });
    }

    const orderItemsToInsert = order_items || items || [];

    // Generate order_code
    const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(order_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
                       FROM orders WHERE shop_id = $1 AND order_code LIKE 'DH%'`;
    const codeResult = await client.query(codeQuery, [shop_id]);
    const order_code = 'DH' + codeResult.rows[0].next_number.toString();

    await client.query('BEGIN');

    const branch_id = await resolveBranchForWrite(req, client);

    // Price every line from product_variants.price - never trust a client-supplied price.
    const { items: pricedItems, subtotal } = await priceOrderItems(client, { shop_id, order_items: orderItemsToInsert });

    let discount_amount = 0;
    let promotion_id = null;
    let appliedPromotionCode = null;
    if (promotion_code) {
      const applied = await validateAndApplyPromotion(client, { code: promotion_code, shop_id, subtotal });
      discount_amount = applied.discount_amount;
      promotion_id = applied.promotion_id;
      appliedPromotionCode = applied.promotion_code;
      await client.query('UPDATE promotions SET used_count = used_count + 1 WHERE id = $1', [promotion_id]);
    }

    const validShippingFee = Math.round(Number(shipping_fee) || 0);
    const total_price = subtotal - discount_amount + validShippingFee;

    // Handle customer_id - use null if not provided or invalid
    const validCustomerId = customer_id && !isNaN(customer_id) ? customer_id : null;

    // Handle delivery_time - use null if not provided
    const validDeliveryTime = delivery_time || null;

    // Stock is NOT deducted here - it's deducted on the pending -> shipping transition
    // (see changeOrderStatus below), so a pending order cancelled right away needs no reversal.
    const orderResult = await client.query(
      `INSERT INTO orders
        (customer_id, shipping_address, subtotal, discount_amount, shipping_fee, total_price,
         status, shop_id, order_code, delivery_time, promotion_id, promotion_code, branch_id)
       VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9,$10,$11,$12) RETURNING *`,
      [validCustomerId, shipping_address, subtotal, discount_amount, validShippingFee, total_price,
       shop_id, order_code, validDeliveryTime, promotion_id, appliedPromotionCode, branch_id]
    );
    const newOrder = orderResult.rows[0];

    const insertedItems = [];
    for (const item of pricedItems) {
      const itemResult = await client.query(
        `INSERT INTO order_items (order_id, product_id, product_variant_id, quantity, price, cost_price, subtotal)
         VALUES ($1,$2,$3,$4,$5,0,$6) RETURNING *`,
        [newOrder.id, item.product_id, item.product_variant_id, item.quantity, item.price, item.subtotal]
      );
      insertedItems.push(itemResult.rows[0]);
    }

    await client.query('COMMIT');
    const io = getIo();
    if (io) {
      io.emit('new-order', { ...newOrder, order_items: insertedItems });
    }

    // Thông báo đẩy chạy SONG SONG với socket, không thay thế nó:
    // - socket: cập nhật tức thời cho tab đang mở.
    // - push: báo được cả khi đã đóng tab, kể cả trên điện thoại đã cài ứng dụng.
    // Không await để việc tạo đơn không phải chờ dịch vụ đẩy của bên thứ ba.
    sendToShop(newOrder.shop_id, {
      title: 'Đơn hàng mới',
      body: `${newOrder.order_code || `#${newOrder.id}`} · ${Number(newOrder.total_price || 0).toLocaleString('vi-VN')}\u20ab`,
      url: '/orders',
      tag: `order-${newOrder.id}`,
    }, { branchId: newOrder.branch_id }).catch(() => {});

    res.status(201).json({ ...newOrder, order_items: insertedItems });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Create order error:', error);
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    next(error);
  } finally {
    client.release();
  }
};

// Only allowed while an order is still 'pending' - once "Xác nhận xử lý (trừ kho)" moves it
// to 'shipping', stock/cost/promotion side effects have already been applied off the
// original items, so editing past that point would desync inventory from the order.
// Re-prices and re-totals from scratch (like createOrder), then replaces order_items wholesale.
exports.updateOrder = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { id } = req.params;
    const { customer_id, shipping_address, delivery_time, shipping_fee, promotion_code, order_items, items } = req.body;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');

    const branch_id = await getEffectiveBranchId(req);
    const orderFilters = ['id = $1', 'shop_id = $2'];
    const orderValues = [id, shop_id];
    if (branch_id) {
      orderValues.push(branch_id);
      orderFilters.push(`branch_id = $${orderValues.length}`);
    }
    const orderResult = await client.query(
      `SELECT * FROM orders WHERE ${orderFilters.join(' AND ')} FOR UPDATE`,
      orderValues
    );
    if (orderResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
    }
    const order = orderResult.rows[0];

    if (order.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Đơn hàng đã được xác nhận xử lý, không thể sửa nữa' });
    }

    if (!shipping_address) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Địa chỉ giao hàng là bắt buộc' });
    }

    const orderItemsToPrice = order_items || items || [];
    const { items: pricedItems, subtotal } = await priceOrderItems(client, { shop_id, order_items: orderItemsToPrice });

    let discount_amount = 0;
    let promotion_id = null;
    let appliedPromotionCode = null;

    if (promotion_code) {
      if (order.promotion_id && order.promotion_code !== promotion_code) {
        await client.query('UPDATE promotions SET used_count = GREATEST(used_count - 1, 0) WHERE id = $1', [order.promotion_id]);
      }
      const applied = await validateAndApplyPromotion(client, { code: promotion_code, shop_id, subtotal });
      discount_amount = applied.discount_amount;
      promotion_id = applied.promotion_id;
      appliedPromotionCode = applied.promotion_code;
      if (promotion_id !== order.promotion_id) {
        await client.query('UPDATE promotions SET used_count = used_count + 1 WHERE id = $1', [promotion_id]);
      }
    } else if (order.promotion_id) {
      await client.query('UPDATE promotions SET used_count = GREATEST(used_count - 1, 0) WHERE id = $1', [order.promotion_id]);
    }

    const validShippingFee = Math.round(Number(shipping_fee) || 0);
    const total_price = subtotal - discount_amount + validShippingFee;
    const validCustomerId = customer_id && !isNaN(customer_id) ? customer_id : null;
    const validDeliveryTime = delivery_time || null;

    const updateResult = await client.query(
      `UPDATE orders SET customer_id = $1, shipping_address = $2, subtotal = $3, discount_amount = $4,
        shipping_fee = $5, total_price = $6, delivery_time = $7, promotion_id = $8, promotion_code = $9
       WHERE id = $10 AND shop_id = $11 RETURNING *`,
      [validCustomerId, shipping_address, subtotal, discount_amount, validShippingFee, total_price,
       validDeliveryTime, promotion_id, appliedPromotionCode, id, shop_id]
    );

    await client.query('DELETE FROM order_items WHERE order_id = $1', [id]);
    const insertedItems = [];
    for (const item of pricedItems) {
      const itemResult = await client.query(
        `INSERT INTO order_items (order_id, product_id, product_variant_id, quantity, price, cost_price, subtotal)
         VALUES ($1,$2,$3,$4,$5,0,$6) RETURNING *`,
        [id, item.product_id, item.product_variant_id, item.quantity, item.price, item.subtotal]
      );
      insertedItems.push(itemResult.rows[0]);
    }

    await logActivity({ client, req }, {
      action: 'order.update',
      entity_type: 'order',
      entity_id: Number(id),
      entity_label: updateResult.rows[0]?.order_code || `#${id}`,
      branch_id: updateResult.rows[0]?.branch_id,
      detail: { total_price, item_count: insertedItems.length },
    });

    await client.query('COMMIT');
    res.json(redactOrders(req.user, { ...updateResult.rows[0], order_items: insertedItems }));
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    next(error);
  } finally {
    client.release();
  }
};

exports.deleteOrder = async (req, res, next) => {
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

    // KHÔNG cho xóa đơn đã động tới kho hoặc đã ghi nhận doanh thu.
    //
    // Hàm này chỉ chạy đúng một câu DELETE: kho không được hoàn lại, doanh thu
    // tích lũy của khách (customers.total_spent) không được trừ đi, lượt dùng mã
    // khuyến mại cũng không được trả. Xóa một đơn 'shipping' hay 'completed' vì
    // thế làm hỏng cả tồn kho lẫn sổ sách, mà không để lại dấu vết nào.
    //
    // Dữ liệu thật đã cho thấy hậu quả: có 2 khách hàng mang total_spent > 0
    // trong khi không còn đơn hoàn thành nào.
    //
    // Đường đúng là HỦY đơn - changeOrderStatus hoàn kho, trả lượt khuyến mại và
    // giữ lại lịch sử. Xóa chỉ dành cho đơn chưa đụng tới cái gì.
    const existing = await db.query(
      `SELECT id, order_code, status FROM orders WHERE ${filters.join(' AND ')}`,
      values
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
    }
    const current = String(existing.rows[0].status || '').toLowerCase();
    if (current === 'shipping' || current === 'completed') {
      return res.status(409).json({
        error: current === 'shipping'
          ? 'Không xóa được đơn đang giao vì kho đã bị trừ. Hãy dùng "Hủy đơn" để hệ thống hoàn lại nguyên liệu, rồi xóa sau nếu cần.'
          : 'Không xóa được đơn đã hoàn thành vì doanh thu đã được ghi nhận. Xóa đi sẽ làm sai số liệu báo cáo và tổng chi tiêu của khách.',
      });
    }

    // RETURNING đủ thông tin để dòng nhật ký còn đọc được sau khi đơn đã biến mất.
    const query = `DELETE FROM orders WHERE ${filters.join(' AND ')} RETURNING id, order_code, status, total_price, branch_id`;
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
    }

    const deleted = result.rows[0];
    await logActivity({ req }, {
      action: 'order.delete',
      entity_type: 'order',
      entity_id: deleted.id,
      entity_label: deleted.order_code || `#${deleted.id}`,
      branch_id: deleted.branch_id,
      detail: { status: deleted.status, total_price: deleted.total_price },
    });

    res.json({ message: 'Order deleted successfully' });
  } catch (error) {
    next(error);
  }
};

// Reverses whatever allocateInventoryForOrderItem deducted for this order on the
// pending -> shipping transition: restores packaging/ingredient-packaging batch
// remaining_quantity (via the logs they wrote) and raw ingredient stock_quantity
// (found by the exact note it wrote, since inventory_logs has no order_id column).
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

  const ingredientBatchDeductions = await client.query(
    `SELECT batch_id, SUM(quantity) AS total_quantity
     FROM ingredient_packaging_logs
     WHERE order_id = $1 AND change_type = 'export'
     GROUP BY batch_id`,
    [orderId]
  );
  for (const row of ingredientBatchDeductions.rows) {
    await client.query(
      'UPDATE ingredient_packaging_batches SET remaining_quantity = remaining_quantity + $1 WHERE id = $2',
      [row.total_quantity, row.batch_id]
    );
    await client.query(
      `INSERT INTO ingredient_packaging_logs (batch_id, order_id, change_type, quantity, note, shop_id)
       VALUES ($1, $2, 'return', $3, $4, $5)`,
      [row.batch_id, orderId, row.total_quantity, `Hoàn gói nguyên liệu do hủy đơn ${orderCode}`, shop_id]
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

  // packaging_material_logs has no order_id column, so - like inventory_logs above -
  // reversal is found by matching the exact note the shipping transition wrote.
  const materialNote = `Trừ vật tư cho đơn ${orderCode}`;
  const materialDeductions = await client.query(
    `SELECT packaging_material_id, SUM(quantity) AS total_quantity
     FROM packaging_material_logs
     WHERE shop_id = $1 AND change_type = 'export' AND note = $2
     GROUP BY packaging_material_id`,
    [shop_id, materialNote]
  );
  for (const row of materialDeductions.rows) {
    await client.query(
      'UPDATE packaging_materials SET stock_quantity = stock_quantity + $1 WHERE id = $2 AND shop_id = $3',
      [row.total_quantity, row.packaging_material_id, shop_id]
    );
    await client.query(
      `INSERT INTO packaging_material_logs (packaging_material_id, change_type, quantity, note, shop_id)
       VALUES ($1, 'import', $2, $3, $4)`,
      [row.packaging_material_id, row.total_quantity, `Hoàn vật tư do hủy đơn ${orderCode}`, shop_id]
    );
  }
};

const STATUS_TRANSITIONS = {
  pending: ['shipping', 'cancelled'],
  shipping: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

// Runs the side effects for one status transition inside the caller's transaction and
// returns the updated order row:
// - pending -> shipping: allocates inventory per order_item (packaging bags -> ingredient
//   packs -> raw stock, via the shared 3-tier allocateInventoryForOrderItem), freezes
//   cost_price per line and orders.total_cost (food/recipe cost). Also deducts whatever
//   packaging materials (vật tư - cups, boxes, bags, ...) staff manually records as used for
//   this order (packaging_materials param), which become orders.total_expense (a separate
//   cost bucket from recipe ingredients). Throws (insufficient) if stock can't cover it.
// - shipping -> completed: records the actual shipping fee (only known once delivered),
//   recognizes revenue (customers.total_spent) and computes profit as
//   total_price - total_cost - total_expense - actual_shipping_fee.
// - * -> cancelled: reverses inventory (including packaging materials) only if it was actually
//   deducted (i.e. previous status was 'shipping'; a cancel straight from 'pending' never
//   touched stock), and releases the promotion's used_count if one was applied.
const changeOrderStatus = async (client, { id, shop_id, trang_thai, order, actual_shipping_fee, packaging_materials }) => {
  const currentStatus = order.status;
  const orderCode = order.order_code || id;

  const allowed = STATUS_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(trang_thai)) {
    const err = new Error(`Không được phép chuyển trạng thái từ "${currentStatus}" sang "${trang_thai}"`);
    err.status = 400;
    err.isTransitionError = true;
    throw err;
  }

  if (trang_thai === 'shipping') {
    const itemsResult = await client.query(
      `SELECT oi.*, p.name AS product_name, pv.name AS variant_name
       FROM order_items oi
       LEFT JOIN product_variants pv ON oi.product_variant_id = pv.id
       LEFT JOIN products p ON pv.product_id = p.id
       WHERE oi.order_id = $1`,
      [id]
    );
    let total_cost = 0;
    // Những món chưa khai báo công thức: không trừ được kho, giá vốn tính bằng 0.
    // Gom lại để trả về cho người dùng biết đơn này có phần giá vốn chưa được tính.
    const missingRecipeItems = [];
    for (const item of itemsResult.rows) {
      const { cost_price, missingRecipe } = await allocateInventoryForOrderItem(client, {
        product_variant_id: item.product_variant_id,
        quantity: item.quantity,
        shop_id,
        branch_id: order.branch_id,
        order_id: id,
        order_code: orderCode,
      });
      if (missingRecipe) {
        missingRecipeItems.push({
          product_variant_id: item.product_variant_id,
          name: [item.product_name, item.variant_name].filter(Boolean).join(' - ') || `Biến thể #${item.product_variant_id}`,
          quantity: item.quantity,
        });
      }
      await client.query('UPDATE order_items SET cost_price = $1 WHERE id = $2', [cost_price, item.id]);
      total_cost += cost_price;
    }
    await client.query('UPDATE orders SET total_cost = $1 WHERE id = $2', [total_cost, id]);
    // Đính vào order để updateOrderStatus trả ngược lên giao diện.
    order.__missingRecipeItems = missingRecipeItems;

    let materialsCost = 0;
    if (Array.isArray(packaging_materials) && packaging_materials.length > 0) {
      const insufficientMaterials = [];
      for (const line of packaging_materials) {
        const materialId = line.packaging_material_id;
        const qty = Number(line.quantity);
        if (!materialId || !qty || qty <= 0) continue;

        const matResult = await client.query(
          'SELECT name, stock_quantity, avg_price FROM packaging_materials WHERE id = $1 AND shop_id = $2 FOR UPDATE',
          [materialId, shop_id]
        );
        if (matResult.rows.length === 0) {
          throw Object.assign(new Error('Vật tư không tồn tại'), { status: 400 });
        }
        const mat = matResult.rows[0];
        if (Number(mat.stock_quantity) < qty) {
          insufficientMaterials.push({
            packaging_material_id: materialId,
            ingredient_name: mat.name,
            needed_quantity: qty,
            stock_quantity: Number(mat.stock_quantity),
          });
          continue;
        }

        await client.query('UPDATE packaging_materials SET stock_quantity = stock_quantity - $1 WHERE id = $2', [qty, materialId]);
        await client.query(
          `INSERT INTO packaging_material_logs (packaging_material_id, change_type, quantity, note, shop_id)
           VALUES ($1, 'export', $2, $3, $4)`,
          [materialId, qty, `Trừ vật tư cho đơn ${orderCode}`, shop_id]
        );
        materialsCost += qty * Number(mat.avg_price || 0);
      }
      if (insufficientMaterials.length > 0) {
        const err = new Error('Kho vật tư không đủ để xử lý đơn hàng');
        err.status = 400;
        err.insufficient = insufficientMaterials;
        throw err;
      }
    }

    // orders.total_expense is INTEGER but packaging_materials.avg_price is FLOAT, so round.
    await client.query('UPDATE orders SET total_expense = $1 WHERE id = $2', [Math.round(materialsCost), id]);
  } else if (trang_thai === 'completed') {
    const validActualShippingFee = actual_shipping_fee !== undefined && actual_shipping_fee !== null && actual_shipping_fee !== ''
      ? Math.round(Number(actual_shipping_fee)) : null;
    if (validActualShippingFee !== null) {
      await client.query('UPDATE orders SET actual_shipping_fee = $1 WHERE id = $2', [validActualShippingFee, id]);
    }

    if (order.customer_id) {
      await client.query('UPDATE customers SET total_spent = total_spent + $1 WHERE id = $2', [order.total_price, order.customer_id]);
    }
    const orderRow = await client.query('SELECT total_cost, total_expense, actual_shipping_fee FROM orders WHERE id = $1', [id]);
    const { total_cost, total_expense, actual_shipping_fee: shippingFeeActual } = orderRow.rows[0];
    const profit = Number(order.total_price) - Number(total_cost) - Number(total_expense) - Number(shippingFeeActual || 0);
    await client.query('UPDATE orders SET profit = $1 WHERE id = $2', [profit, id]);
  } else if (trang_thai === 'cancelled') {
    if (currentStatus === 'shipping') {
      await reverseInventoryForOrder(client, id, shop_id, orderCode);
      await client.query('UPDATE order_items SET cost_price = 0 WHERE order_id = $1', [id]);
      await client.query('UPDATE orders SET total_cost = 0, total_expense = 0, actual_shipping_fee = NULL WHERE id = $1', [id]);
    }
    if (order.promotion_id) {
      await client.query('UPDATE promotions SET used_count = GREATEST(used_count - 1, 0) WHERE id = $1', [order.promotion_id]);
    }
  }

  const result = await client.query(
    'UPDATE orders SET status = $1 WHERE id = $2 AND shop_id = $3 RETURNING *',
    [trang_thai, id, shop_id]
  );
  return result.rows[0];
};

exports.updateOrderStatus = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { id } = req.params;
    const { trang_thai, actual_shipping_fee, packaging_materials } = req.body;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');
    const branch_id = await getEffectiveBranchId(req);
    const orderFilters = ['id = $1', 'shop_id = $2'];
    const orderValues = [id, shop_id];
    if (branch_id) {
      orderValues.push(branch_id);
      orderFilters.push(`branch_id = $${orderValues.length}`);
    }
    const orderCheck = await client.query(`SELECT * FROM orders WHERE ${orderFilters.join(' AND ')} FOR UPDATE`, orderValues);
    if (orderCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
    }

    const previousOrder = orderCheck.rows[0];
    const updatedOrder = await changeOrderStatus(client, {
      id, shop_id, trang_thai, order: previousOrder, actual_shipping_fee, packaging_materials,
    });

    // Ghi trong CÙNG transaction: nếu thao tác bị rollback thì dòng nhật ký cũng
    // biến mất, không để lại ghi chép về một việc chưa từng xảy ra.
    await logActivity({ client, req }, {
      action: `order.${trang_thai}`,
      entity_type: 'order',
      entity_id: Number(id),
      entity_label: previousOrder.order_code || `#${id}`,
      branch_id: previousOrder.branch_id,
      detail: {
        from: previousOrder.status,
        to: trang_thai,
        total_price: previousOrder.total_price,
        customer_id: previousOrder.customer_id,
        ...(actual_shipping_fee != null ? { actual_shipping_fee } : {}),
      },
    });

    await client.query('COMMIT');

    // Cảnh báo (không phải lỗi): đơn đã xử lý xong, nhưng có món chưa có công
    // thức nên phần giá vốn đó bằng 0 và kho không bị trừ cho món đó.
    const missingRecipeItems = previousOrder.__missingRecipeItems || [];
    res.json({
      message: 'Cập nhật trạng thái thành công',
      order: redactOrders(req.user, updatedOrder),
      ...(missingRecipeItems.length > 0 ? { warning_missing_recipe: missingRecipeItems } : {}),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.insufficient) {
      return res.status(error.status || 400).json({ error: error.message, insufficient: error.insufficient });
    }
    if (error.isTransitionError) {
      return res.status(error.status).json({ message: error.message });
    }
    next(error);
  } finally {
    client.release();
  }
};

// SePay webhook confirmation: payment received, so start processing (pending -> shipping),
// which is what actually deducts inventory. A human later marks it 'completed' on delivery.
exports.processOrder = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');
    const orderCheck = await client.query('SELECT * FROM orders WHERE id = $1 AND shop_id = $2 FOR UPDATE', [id, shop_id]);
    if (orderCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
    }
    const order = orderCheck.rows[0];
    if (order.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Đơn hàng ở trạng thái này không được xử lý thêm.' });
    }

    const updatedOrder = await changeOrderStatus(client, { id, shop_id, trang_thai: 'shipping', order });
    await client.query('COMMIT');
    res.json({ message: 'Order processed and inventory updated', order: redactOrders(req.user, updatedOrder) });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.insufficient) {
      return res.status(error.status || 400).json({ error: error.message, insufficient: error.insufficient });
    }
    next(error);
  } finally {
    client.release();
  }
};
