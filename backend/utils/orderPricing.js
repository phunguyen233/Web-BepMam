// Prices order items server-side from product_variants.price - staff/customers must never
// be able to hand-type a price. Returns per-line data plus the order subtotal.
const priceOrderItems = async (client, { shop_id, order_items }) => {
  if (!Array.isArray(order_items) || order_items.length === 0) {
    throw Object.assign(new Error('Đơn hàng phải có ít nhất 1 sản phẩm'), { status: 400 });
  }

  const priced = [];
  let subtotal = 0;

  for (const item of order_items) {
    const productVariantId = item.product_variant_id || item.ma_bien_the;
    if (!productVariantId) {
      throw Object.assign(new Error('Vui lòng chọn biến thể sản phẩm cho từng món trong đơn hàng'), { status: 400 });
    }
    const quantity = Number(item.quantity || item.so_luong);
    if (!quantity || quantity <= 0) {
      throw Object.assign(new Error('Số lượng sản phẩm không hợp lệ'), { status: 400 });
    }

    const variantResult = await client.query(
      `SELECT pv.id, pv.price, pv.product_id
       FROM product_variants pv
       JOIN products p ON pv.product_id = p.id
       WHERE pv.id = $1 AND p.shop_id = $2`,
      [productVariantId, shop_id]
    );
    if (variantResult.rows.length === 0) {
      throw Object.assign(new Error('Sản phẩm không tồn tại hoặc không thuộc cửa hàng này'), { status: 400 });
    }
    const variant = variantResult.rows[0];
    const price = Number(variant.price);
    const lineSubtotal = price * quantity;
    subtotal += lineSubtotal;

    priced.push({
      product_id: variant.product_id,
      product_variant_id: variant.id,
      quantity,
      price,
      subtotal: lineSubtotal,
    });
  }

  return { items: priced, subtotal };
};

module.exports = { priceOrderItems };
