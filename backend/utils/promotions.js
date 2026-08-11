// Validates a promotion code against a subtotal and computes the discount, without
// mutating anything (used_count is incremented/decremented explicitly by the caller
// so that path is visible in one place per order transaction).
const validateAndApplyPromotion = async (client, { code, shop_id, subtotal }) => {
  const result = await client.query(
    `SELECT * FROM promotions WHERE code = $1 AND shop_id = $2`,
    [code, shop_id]
  );
  if (result.rows.length === 0) {
    throw Object.assign(new Error('Mã khuyến mại không tồn tại'), { status: 400 });
  }
  const promo = result.rows[0];

  if (!promo.is_active) {
    throw Object.assign(new Error('Mã khuyến mại đã bị tắt'), { status: 400 });
  }
  const now = new Date();
  if (now < new Date(promo.start_at)) {
    throw Object.assign(new Error('Mã khuyến mại chưa bắt đầu'), { status: 400 });
  }
  if (now > new Date(promo.end_at)) {
    throw Object.assign(new Error('Mã khuyến mại đã hết hạn'), { status: 400 });
  }
  if (promo.usage_limit !== null && promo.used_count >= promo.usage_limit) {
    throw Object.assign(new Error('Mã khuyến mại đã hết lượt sử dụng'), { status: 400 });
  }
  if (Number(subtotal) < Number(promo.min_order_amount)) {
    throw Object.assign(new Error(`Đơn hàng phải từ ${Number(promo.min_order_amount).toLocaleString('vi-VN')}đ để áp dụng mã này`), { status: 400 });
  }

  let discount_amount;
  if (promo.discount_type === 'percentage') {
    discount_amount = Math.floor(Number(subtotal) * Number(promo.discount_value) / 100);
    if (promo.max_discount_amount !== null) {
      discount_amount = Math.min(discount_amount, Number(promo.max_discount_amount));
    }
  } else {
    discount_amount = Number(promo.discount_value);
  }
  discount_amount = Math.min(discount_amount, Number(subtotal));

  return { promotion_id: promo.id, promotion_code: promo.code, discount_amount };
};

module.exports = { validateAndApplyPromotion };
