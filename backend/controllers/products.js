const db = require('../config/db');
const { uploadImage, deleteImage } = require('../utils/cloudinaryUpload');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');

exports.getAllProducts = async (req, res, next) => {
  try {
    const { active, category_id, search } = req.query;
    // Support both admin token and API key authentication
    const shop_id = req.user.shop_id;
    // Storefront (role 'shop') always sees the whole shop's catalog regardless of branch.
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
    const query = `
      SELECT p.*, c.name AS category_name
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      ${whereClause}
      ORDER BY p.id
    `;
    const result = await db.query(query, values);
    const products = result.rows;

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

    res.json(products);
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

    res.json(product);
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

    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
    }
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

    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
    }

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

    const query = `DELETE FROM products WHERE ${filters.join(' AND ')} RETURNING id, image_url`;

    const result = await db.query(query, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
    }

    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    // Foreign key violation: product is referenced by existing orders and cannot be hard-deleted
    if (error.code === '23503') {
      return res.status(409).json({
        error: 'Không thể xóa sản phẩm này vì đã có đơn hàng sử dụng sản phẩm. Vui lòng ẩn sản phẩm (chuyển trạng thái "Hết hàng") thay vì xóa.',
      });
    }
    next(error);
  }
};
