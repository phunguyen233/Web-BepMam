const db = require('../config/db');
const { uploadImage, deleteImage } = require('../utils/cloudinaryUpload');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');
const { wantsPaging, parsePaging, withPaging, stripTotal } = require('../utils/pagination');
const { logActivity, diffFields } = require('../utils/activityLog');
const { redactProducts } = require('../utils/redactForRole');

// Những trường đáng ghi vào nhật ký khi sửa sản phẩm. Giá bán và giá vốn là hai
// thứ hay bị hỏi lại nhất ("ai hạ giá món này?"), trạng thái hiển thị đứng thứ ba.
const PRODUCT_LOGGED_FIELDS = ['name', 'price', 'cost_price', 'category_id', 'is_active', 'product_code'];

// Đọc bản ghi trước khi sửa để so sánh được cũ/mới. Một truy vấn nhỏ thêm, đổi
// lại nhật ký nói được "giá từ 25.000 lên 30.000" thay vì chỉ "đã sửa sản phẩm".
const loadProductForLog = async (id, shop_id) => {
  const result = await db.query('SELECT * FROM products WHERE id = $1 AND shop_id = $2', [id, shop_id]);
  return result.rows[0] || null;
};

// Ghi nhật ký cho cả hai đường sửa sản phẩm (có ảnh và không ảnh) - chúng dùng
// chung một câu UPDATE nên cũng nên dùng chung một chỗ ghi nhật ký.
const logProductUpdate = async (req, before, after) => {
  const changes = diffFields(before, after, PRODUCT_LOGGED_FIELDS);
  if (!changes) return;
  await logActivity({ req }, {
    action: 'product.update',
    entity_type: 'product',
    entity_id: after.id,
    entity_label: after.name,
    branch_id: after.branch_id,
    detail: changes,
  });
};

exports.getAllProducts = async (req, res, next) => {
  try {
    const { active, category_id, search } = req.query;
    // Support both admin token and API key authentication
    const shop_id = req.user.shop_id;
    // Storefront (role 'shop', x-api-key) is scoped to the shop's main branch, like its orders.
    const branch_id = await getEffectiveBranchId(req);
    const filters = [];
    const values = [];

    // Always filter by shop_id
    values.push(shop_id);
    filters.push(`p.shop_id = $${values.length}`);

    if (branch_id) {
      values.push(branch_id);
      filters.push(`p.branch_id = $${values.length}`);
    }

    if (active !== undefined) {
      values.push(active === 'true');
      filters.push(`p.is_active = $${values.length}`);
    }
    if (category_id) {
      values.push(category_id);
      filters.push(`p.category_id = $${values.length}`);
    }
    if (search) {
      values.push(`%${search}%`);
      filters.push(`p.name ILIKE $${values.length}`);
    }

    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';

    // Tổng số sản phẩm đang bán / đang ẩn tính trên TOÀN BỘ danh mục khớp bộ lọc,
    // không phải chỉ trang đang xem - các thẻ số liệu trên giao diện cần con số
    // thật chứ không phải "20 dòng đầu tiên".
    const paging = wantsPaging(req) ? parsePaging(req) : null;

    const baseQuery = `
      SELECT p.*, c.name AS category_name${paging ? ', COUNT(*) OVER()::INT AS total_count' : ''}
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      ${whereClause}
      ORDER BY p.id`;

    const { sql, values: queryValues } = paging
      ? withPaging(baseQuery, values, paging)
      : { sql: baseQuery, values };

    const result = await db.query(sql, queryValues);
    const { total, rows: pagedRows } = paging
      ? stripTotal(result.rows)
      : { total: result.rows.length, rows: result.rows };
    const products = pagedRows;

    if (products.length > 0) {
      const productIds = products.map((p) => p.id);
      const variantsResult = await db.query(
        `SELECT pv.*, u.symbol AS unit_symbol
         FROM product_variants pv
         LEFT JOIN units u ON u.id = pv.unit_id
         WHERE pv.product_id = ANY($1::int[]) ORDER BY pv.quantity NULLS LAST, pv.id`,
        [productIds]
      );
      const variantsByProduct = {};
      for (const variant of variantsResult.rows) {
        if (!variantsByProduct[variant.product_id]) variantsByProduct[variant.product_id] = [];
        variantsByProduct[variant.product_id].push(variant);
      }
      for (const product of products) {
        product.variants = variantsByProduct[product.id] || [];
      }
    }

    if (paging) {
      // Bộ đếm "Đang bán / Đang ẩn" cố ý BỎ QUA bộ lọc trạng thái, nếu không thì
      // chọn tab "Đang ẩn" sẽ làm số "Đang bán" tụt về 0.
      //
      // Phải dựng lại mảng tham số riêng chứ không cắt bớt mệnh đề từ mảng cũ:
      // Postgres báo lỗi ngay khi số tham số truyền vào nhiều hơn số placeholder
      // thật sự xuất hiện trong câu truy vấn.
      const statsValues = [shop_id];
      const statsFilters = ['p.shop_id = $1'];
      const addStat = (value) => { statsValues.push(value); return `$${statsValues.length}`; };
      if (branch_id) statsFilters.push(`p.branch_id = ${addStat(branch_id)}`);
      if (category_id) statsFilters.push(`p.category_id = ${addStat(category_id)}`);
      if (search) statsFilters.push(`p.name ILIKE ${addStat(`%${search}%`)}`);

      const statsResult = await db.query(
        `SELECT COUNT(*)::INT AS total,
                COUNT(*) FILTER (WHERE p.is_active IS NOT FALSE)::INT AS active,
                COUNT(*) FILTER (WHERE p.is_active IS FALSE)::INT AS hidden
         FROM products p WHERE ${statsFilters.join(' AND ')}`,
        statsValues
      );
      return res.json({
        data: redactProducts(req.user, products),
        total,
        page: paging.page,
        limit: paging.limit,
        summary: statsResult.rows[0],
      });
    }

    res.json(redactProducts(req.user, products));
  } catch (error) {
    next(error);
  }
};

exports.getProductById = async (req, res, next) => {
  try {
    const { id } = req.params;
    // Support both admin token and API key authentication
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['p.id = $1', 'p.shop_id = $2'];
    const values = [id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`p.branch_id = $${values.length}`);
    }

    const query = `SELECT p.*, c.name AS category_name
                   FROM products p
                   LEFT JOIN categories c ON p.category_id = c.id
                   WHERE ${filters.join(' AND ')}`;

    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
    }
    
    const product = result.rows[0];

    // Fetch variants, each with its own recipe ingredients
    try {
      const variantsResult = await db.query(
        `SELECT pv.*, u.symbol AS unit_symbol
         FROM product_variants pv
         LEFT JOIN units u ON u.id = pv.unit_id
         WHERE pv.product_id = $1 ORDER BY pv.quantity NULLS LAST, pv.id`,
        [id]
      );
      const variants = variantsResult.rows;

      if (variants.length > 0) {
        const variantIds = variants.map((v) => v.id);
        const ingredientsResult = await db.query(
          `SELECT r.product_variant_id, i.name AS ingredient_name, ri.quantity, u.symbol AS unit_symbol
           FROM recipes r
           JOIN recipe_ingredients ri ON r.id = ri.recipe_id
           JOIN ingredients i ON ri.ingredient_id = i.id
           LEFT JOIN units u ON ri.unit_id = u.id
           WHERE r.product_variant_id = ANY($1::int[])`,
          [variantIds]
        );
        const ingredientsByVariant = {};
        for (const row of ingredientsResult.rows) {
          if (!ingredientsByVariant[row.product_variant_id]) ingredientsByVariant[row.product_variant_id] = [];
          ingredientsByVariant[row.product_variant_id].push(row);
        }
        for (const variant of variants) {
          variant.ingredients = ingredientsByVariant[variant.id] || [];
        }
      }

      product.variants = variants;
    } catch (err) {
      console.error("Error fetching product variants:", err);
      product.variants = [];
    }

    res.json(redactProducts(req.user, product));
  } catch (error) {
    next(error);
  }
};

exports.createProduct = async (req, res, next) => {
  try {
    const { name, price, cost_price, description, image_url, category_id, is_active } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await resolveBranchForWrite(req);

    if (!name || !price) {
      return res.status(400).json({ error: 'Tên và giá là bắt buộc' });
    }

    // Generate product_code
    const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(product_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
                       FROM products WHERE shop_id = $1 AND product_code LIKE 'SP%'`;
    const codeResult = await db.query(codeQuery, [shop_id]);
    const nextNumber = codeResult.rows[0].next_number;
    const product_code = 'SP' + nextNumber.toString();

    const result = await db.query(
      `INSERT INTO products (name, price, cost_price, description, image_url, category_id, shop_id, is_active, product_code, branch_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [name, price, cost_price || 0, description, image_url, category_id, shop_id, is_active !== false, product_code, branch_id]
    );
    const product = result.rows[0];

    // Every product needs at least one sellable variant
    const variantResult = await db.query(
      `INSERT INTO product_variants (product_id, name, price, cost_price)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [product.id, 'Mặc định', product.price, product.cost_price]
    );
    product.variants = [variantResult.rows[0]];

    res.status(201).json(product);
  } catch (error) {
    next(error);
  }
};

exports.createProductWithImage = async (req, res, next) => {
  try {
    const { name, price, cost_price, description, category_id, is_active, image_base64 } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await resolveBranchForWrite(req);

    if (!name || !price) {
      return res.status(400).json({ error: 'Tên và giá là bắt buộc' });
    }

    // Generate product_code
    const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(product_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
                       FROM products WHERE shop_id = $1 AND product_code LIKE 'SP%'`;
    const codeResult = await db.query(codeQuery, [shop_id]);
    const nextNumber = codeResult.rows[0].next_number;
    const product_code = 'SP' + nextNumber.toString();

    let imageUrl = null;

    // Upload image to Cloudinary if provided
    if (image_base64) {
      const uploadResult = await uploadImage(image_base64, `product-${Date.now()}-${name}`);
      if (!uploadResult.success) {
        return res.status(400).json({ error: 'Tải ảnh lên thất bại', details: uploadResult.error });
      }
      imageUrl = uploadResult.url;
    }

    const result = await db.query(
      `INSERT INTO products (name, price, cost_price, description, image_url, category_id, shop_id, is_active, product_code, branch_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [name, price, cost_price || 0, description, imageUrl, category_id, shop_id, is_active !== false, product_code, branch_id]
    );
    const product = result.rows[0];

    // Every product needs at least one sellable variant
    const variantResult = await db.query(
      `INSERT INTO product_variants (product_id, name, price, cost_price)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [product.id, 'Mặc định', product.price, product.cost_price]
    );
    product.variants = [variantResult.rows[0]];

    res.status(201).json({
      message: 'Product created successfully',
      product
    });
  } catch (error) {
    next(error);
  }
};

exports.updateProduct = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, price, cost_price, description, image_url, category_id, is_active, product_code } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['id = $9', 'shop_id = $10'];
    const values = [name, price, cost_price || 0, description, image_url, category_id, is_active !== false, product_code, id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const query = `UPDATE products SET name = $1, price = $2, cost_price = $3, description = $4,
      image_url = $5, category_id = $6, is_active = $7, product_code = $8
     WHERE ${filters.join(' AND ')} RETURNING *`;

    const before = await loadProductForLog(id, shop_id);
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
    }
    await logProductUpdate(req, before, result.rows[0]);
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updateProductWithImage = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, price, cost_price, description, category_id, is_active, image_base64, old_image_url, product_code } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    let imageUrl = old_image_url;

    // Upload new image if provided
    if (image_base64) {
      const uploadResult = await uploadImage(image_base64, `product-${Date.now()}-${name}`);
      if (!uploadResult.success) {
        return res.status(400).json({ error: 'Tải ảnh lên thất bại', details: uploadResult.error });
      }
      imageUrl = uploadResult.url;
    }

    const filters = ['id = $9', 'shop_id = $10'];
    const values = [name, price, cost_price || 0, description, imageUrl, category_id, is_active !== false, product_code, id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const query = `UPDATE products SET name = $1, price = $2, cost_price = $3, description = $4,
      image_url = $5, category_id = $6, is_active = $7, product_code = $8
     WHERE ${filters.join(' AND ')} RETURNING *`;

    const before = await loadProductForLog(id, shop_id);
    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
    }
    await logProductUpdate(req, before, result.rows[0]);

    res.json({
      message: 'Product updated successfully',
      product: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
};

exports.deleteProduct = async (req, res, next) => {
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

    const query = `DELETE FROM products WHERE ${filters.join(' AND ')} RETURNING id, name, price, image_url, branch_id`;

    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
    }

    const deleted = result.rows[0];
    await logActivity({ req }, {
      action: 'product.delete',
      entity_type: 'product',
      entity_id: deleted.id,
      entity_label: deleted.name,
      branch_id: deleted.branch_id,
      detail: { price: deleted.price },
    });

    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    // Foreign key violation: product is referenced by existing orders and cannot be hard-deleted
    if (error.code === '23503') {
      return res.status(409).json({
        error: 'Không xóa được vì đã có đơn hàng dùng sản phẩm này — xóa đi sẽ làm hỏng số liệu của các đơn cũ. Hãy tắt hiển thị sản phẩm (chuyển sang "Đang ẩn") để ngừng bán mà vẫn giữ lịch sử.',
      });
    }
    next(error);
  }
};
