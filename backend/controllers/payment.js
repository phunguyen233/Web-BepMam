const crypto = require('crypto');
const ordersController = require('./orders');
const db = require('../config/db');
const { getIo } = require('../utils/socket');
const { priceOrderItems } = require('../utils/orderPricing');
const { validateAndApplyPromotion } = require('../utils/promotions');
const { sendToShop } = require('../utils/webPush');
require('dotenv').config();

const SEPAY_SECRET = process.env.SEPAY_SECRET;
const SEPAY_BANK_NAME = process.env.BANK_NAME;
const SEPAY_BANK_ACCOUNT = process.env.BANK_ACCOUNT;
const SEPAY_ACCOUNT_NAME = process.env.ACCOUNT_NAME;
const SEPAY_QR_HOST = process.env.SEPAY_QR_HOST || 'https://qr.sepay.vn/img';
const SEPAY_QR_TEMPLATE = process.env.SEPAY_QR_TEMPLATE || 'compact';

const pad = (value) => value.toString().padStart(2, '0');

const formatDate = (date) => {
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  return `${year}${month}${day}${hours}${minutes}${seconds}`;
};

const getClientIp = (req) => {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.connection?.remoteAddress || req.socket?.remoteAddress || req.ip || '';
};

const hasSePayConfig = () => {
  return Boolean(SEPAY_SECRET && SEPAY_BANK_NAME && SEPAY_BANK_ACCOUNT && SEPAY_ACCOUNT_NAME);
};

const generateSepayQr = () => {
  if (!hasSePayConfig()) {
    throw new Error('Chưa cấu hình SePay');
  }

  const qrUrl = `${SEPAY_QR_HOST}?bank=${encodeURIComponent(SEPAY_BANK_NAME)}&acc=${encodeURIComponent(SEPAY_BANK_ACCOUNT)}&template=${encodeURIComponent(SEPAY_QR_TEMPLATE)}`;
  return {
    qrUrl,
    bankName: SEPAY_BANK_NAME,
    bankAccount: SEPAY_BANK_ACCOUNT,
    accountName: SEPAY_ACCOUNT_NAME,
  };
};

exports.checkout = async (req, res, next) => {
  if (!hasSePayConfig()) {
    return res.status(500).json({ error: 'Chưa cấu hình SePay' });
  }

  try {
    const amount = Number(req.query.amount || req.body.amount);
    const info = String(req.query.info || req.body.info || '').trim();
    const orderId = String(req.query.orderId || req.body.orderId || Date.now().toString()).trim();

    if (!amount || Number.isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Amount phải lớn hơn 0' });
    }
    if (!info) {
      return res.status(400).json({ error: 'Info thanh toán là bắt buộc' });
    }

    const sepayData = generateSepayQr();
    const qrUrl = `${sepayData.qrUrl}&amount=${encodeURIComponent(amount)}&info=${encodeURIComponent(info)}&des=${encodeURIComponent(info)}&addInfo=${encodeURIComponent(info)}`;
    console.log('Generated SePay QR URL (checkout):', qrUrl);
    return res.json({
      method: 'SEPAY',
      qrUrl,
      bankName: sepayData.bankName,
      bankAccount: sepayData.bankAccount,
      accountName: sepayData.accountName,
      amount,
      orderId,
    });
  } catch (error) {
    return next(error);
  }
};

exports.handleSePayWebhook = async (req, res, next) => {
  try {
    // Verify signature header and timestamp to prevent replay attacks
    const sigHeader = req.headers['x-sepay-signature'] || req.headers['x-sepay-signature'.toLowerCase()];
    const tsHeader = req.headers['x-sepay-timestamp'] || req.headers['x-sepay-timestamp'.toLowerCase()];

    if (!sigHeader) {
      return res.status(401).json({ error: 'Thiếu header X-SePay-Signature' });
    }
    if (!tsHeader) {
      return res.status(401).json({ error: 'Thiếu header X-SePay-Timestamp' });
    }

    // Accept header like: "sha256=<hex>" or just the hex
    let signature = String(sigHeader);
    if (signature.startsWith('sha256=')) {
      signature = signature.slice('sha256='.length);
    }

    const timestamp = parseInt(String(tsHeader), 10);
    if (Number.isNaN(timestamp)) {
      return res.status(400).json({ error: 'X-SePay-Timestamp không hợp lệ' });
    }

    const now = Math.floor(Date.now() / 1000);
    const tolerance = Number(process.env.SEPAY_TOLERANCE_SECONDS || 300);
    if (Math.abs(now - timestamp) > tolerance) {
      return res.status(400).json({ error: 'Yêu cầu đã hết hạn (có thể bị phát lại)'});
    }

    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const payloadToSign = `${timestamp}.${rawBody}`;
    const computedHash = crypto.createHmac('sha256', SEPAY_SECRET).update(payloadToSign).digest('hex');

    // Use timingSafeEqual for comparison
    const sigBuf = Buffer.from(signature, 'hex');
    const compBuf = Buffer.from(computedHash, 'hex');
    if (sigBuf.length !== compBuf.length || !crypto.timingSafeEqual(sigBuf, compBuf)) {
      return res.status(401).json({ error: 'Chữ ký không hợp lệ' });
    }

    // SePay webhook doesn't include orderId. The payment QR encodes the order_code into
    // the transfer `content` (or `description`). Extract `DH...` order code from there.
    const content = String(req.body.content || req.body.description || '').trim();
    const match = content.match(/DH\d+/i);
    if (!match) {
      return res.status(400).json({ error: 'Không tìm thấy mã đơn hàng trong content/description' });
    }

    const orderCode = match[0];

    // Validate it's a receiving transfer and amount matches order total
    const transferType = String(req.body.transferType || req.body.transfer_type || '').toLowerCase();
    const transferAmount = Number(req.body.transferAmount || req.body.transfer_amount || req.body.transfer_amount || 0);

    if (transferType !== 'in') {
      return res.status(200).json({ message: 'Không phải giao dịch nhận tiền' });
    }

    const orderQuery = await db.query(
      'SELECT id, shop_id, status, total_price FROM orders WHERE order_code = $1',
      [orderCode]
    );

    if (orderQuery.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
    }

    const order = orderQuery.rows[0];
    const orderTotal = Number(order.total_price || 0);

    if (Number.isNaN(transferAmount) || transferAmount < orderTotal) {
      return res.status(400).json({ error: 'Số tiền không khớp' });
    }
    if (order.status === 'shipping' || order.status === 'completed') {
      return res.json({ message: 'Order already processed', order });
    }
    if (order.status === 'cancelled') {
      return res.status(400).json({ error: 'Đơn hàng đã bị hủy, không thể xử lý' });
    }

    const fakeReq = { params: { id: order.id }, user: { shop_id: order.shop_id } };
    return ordersController.processOrder(fakeReq, res, next);
  } catch (error) {
    next(error);
  }
};

// Create order in DB and return SePay QR data
exports.createSepayOrder = async (req, res, next) => {
  try {
    if (!hasSePayConfig()) {
      return res.status(500).json({ error: 'Chưa cấu hình SePay' });
    }

    const shop_id = req.user.shop_id;
    const { customer_id, shipping_address, promotion_code, shipping_fee, order_items, items, delivery_time } = req.body;
    const requestedOrderId = req.body.orderId || req.body.order_id || req.body.order || null;

    // If an existing order id is provided, use it instead of creating a new order
    if (requestedOrderId) {
      const orderQuery = await db.query('SELECT * FROM orders WHERE id = $1 AND shop_id = $2', [requestedOrderId, shop_id]);
      if (orderQuery.rows.length === 0) {
        return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
      }
      const existingOrder = orderQuery.rows[0];
      const amount = Number(existingOrder.total_price || 0);
      const order_code = existingOrder.order_code || existingOrder.id;
      const sepayData = generateSepayQr();
      const qrUrl = `${sepayData.qrUrl}&amount=${encodeURIComponent(amount)}&info=${encodeURIComponent(order_code)}&des=${encodeURIComponent(order_code)}&addInfo=${encodeURIComponent(order_code)}`;
      console.log('Generated SePay QR URL (existing order):', qrUrl);
      return res.status(200).json({
        order: existingOrder,
        method: 'SEPAY',
        qrUrl,
        amount,
        orderCode: order_code,
        bankName: sepayData.bankName,
        bankAccount: sepayData.bankAccount,
        accountName: sepayData.accountName,
      });
    }

    const orderItemsToInsert = order_items || items || [];

    const client = await db.pool.connect();
    try {
      // generate order_code similar to orders.createOrder
      const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(order_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
                         FROM orders WHERE shop_id = $1 AND order_code LIKE 'DH%'`;
      const codeResult = await client.query(codeQuery, [shop_id]);
      const nextNumber = codeResult.rows[0].next_number;
      const order_code = 'DH' + nextNumber.toString();

      await client.query('BEGIN');

      // Price every line server-side - never trust a client-supplied total. Stock is NOT
      // deducted here; that happens on the pending -> shipping transition (webhook confirmation).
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
      const amount = subtotal - discount_amount + validShippingFee;

      const validCustomerId = customer_id && !isNaN(customer_id) ? customer_id : null;
      const validDeliveryTime = delivery_time || null;
      const orderResult = await client.query(
        `INSERT INTO orders
          (customer_id, shipping_address, subtotal, discount_amount, shipping_fee, total_price,
           status, shop_id, order_code, delivery_time, promotion_id, promotion_code)
         VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9,$10,$11) RETURNING *`,
        [validCustomerId, shipping_address || null, subtotal, discount_amount, validShippingFee, amount,
         shop_id, order_code, validDeliveryTime, promotion_id, appliedPromotionCode]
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

      const sepayData = generateSepayQr();
      const qrUrl = `${sepayData.qrUrl}&amount=${encodeURIComponent(amount)}&info=${encodeURIComponent(order_code)}&des=${encodeURIComponent(order_code)}&addInfo=${encodeURIComponent(order_code)}`;
      console.log('Generated SePay QR URL (new order):', qrUrl);
      return res.status(201).json({
        order: { ...newOrder, order_items: insertedItems },
        method: 'SEPAY',
        qrUrl,
        amount,
        orderCode: order_code,
        bankName: sepayData.bankName,
        bankAccount: sepayData.bankAccount,
        accountName: sepayData.accountName,
      });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    if (error.insufficient) {
      return res.status(error.status || 400).json({ error: error.message, insufficient: error.insufficient });
    }
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    next(error);
  }
};

// Cancel order (from QR modal) - routed through updateOrderStatus so the reversal side
// effects run correctly if the order somehow already reached 'shipping'.
exports.cancelSepayOrder = async (req, res, next) => {
  const fakeReq = { params: req.params, body: { trang_thai: 'cancelled' }, user: req.user };
  return ordersController.updateOrderStatus(fakeReq, res, next);
};

// Mark paid clicked by customer — does not finalize until webhook confirms
exports.markSepayOrderPaid = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    const orderCheck = await db.query('SELECT id, status FROM orders WHERE id = $1 AND shop_id = $2', [id, shop_id]);
    if (orderCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
    }

    // Do not change status here. Webhook will verify and call processOrder to complete.
    return res.json({ message: 'Marked as customer-paid (awaiting SePay confirmation)', order: orderCheck.rows[0] });
  } catch (error) {
    next(error);
  }
};
