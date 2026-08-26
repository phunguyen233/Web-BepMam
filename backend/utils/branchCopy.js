// Copies "catalog" data (categories, ingredients, packaging materials, products with
// their variants/recipes) from one branch to another, generating fresh ids for every
// copied row and remapping every foreign key to point at the new rows - never at the
// source branch's rows, so the new branch ends up fully self-contained.
//
// Deliberately NOT copied: customers, promotions, orders, inventory logs/imports/exports,
// packaging batches - all transactional/operational data that should start empty for a
// branch that just opened, not inherit another branch's history.
//
// product_packaging_materials (BOM) is intentionally skipped: that table doesn't exist in
// this database yet (pre-existing gap, unrelated to branches) even though some controllers
// reference it, so there is nothing to copy from it.
const copyBranchData = async (client, { shopId, sourceBranchId, targetBranchId, options }) => {
  const categoryIdMap = new Map();
  const ingredientIdMap = new Map();
  const materialIdMap = new Map();
  const summary = { categories: 0, ingredients: 0, packaging_materials: 0, products: 0 };

  const copyCategory = async (oldId) => {
    if (!oldId) return null;
    if (categoryIdMap.has(oldId)) return categoryIdMap.get(oldId);
    const src = await client.query('SELECT * FROM categories WHERE id = $1', [oldId]);
    if (src.rows.length === 0) return null;
    const c = src.rows[0];
    const inserted = await client.query(
      'INSERT INTO categories (name, shop_id, description, branch_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [c.name, shopId, c.description, targetBranchId]
    );
    const newId = inserted.rows[0].id;
    categoryIdMap.set(oldId, newId);
    summary.categories += 1;
    return newId;
  };

  const copyIngredient = async (oldId) => {
    if (!oldId) return null;
    if (ingredientIdMap.has(oldId)) return ingredientIdMap.get(oldId);
    const src = await client.query('SELECT * FROM ingredients WHERE id = $1', [oldId]);
    if (src.rows.length === 0) return null;
    const i = src.rows[0];
    // stock_quantity resets to 0 - physical stock belongs to one location, it doesn't
    // exist yet at a branch that just opened. avg_price/warning_threshold carry over
    // as a sensible costing/reorder starting point.
    const inserted = await client.query(
      `INSERT INTO ingredients (name, unit_id, shop_id, stock_quantity, avg_price, warning_threshold, note, branch_id)
       VALUES ($1, $2, $3, 0, $4, $5, $6, $7) RETURNING id`,
      [i.name, i.unit_id, shopId, i.avg_price, i.warning_threshold, i.note, targetBranchId]
    );
    const newId = inserted.rows[0].id;
    ingredientIdMap.set(oldId, newId);
    summary.ingredients += 1;
    return newId;
  };

  const copyMaterial = async (oldId) => {
    if (!oldId) return null;
    if (materialIdMap.has(oldId)) return materialIdMap.get(oldId);
    const src = await client.query('SELECT * FROM packaging_materials WHERE id = $1', [oldId]);
    if (src.rows.length === 0) return null;
    const m = src.rows[0];
    const inserted = await client.query(
      `INSERT INTO packaging_materials (name, unit_id, stock_quantity, avg_price, shop_id, branch_id)
       VALUES ($1, $2, 0, $3, $4, $5) RETURNING id`,
      [m.name, m.unit_id, m.avg_price, shopId, targetBranchId]
    );
    const newId = inserted.rows[0].id;
    materialIdMap.set(oldId, newId);
    summary.packaging_materials += 1;
    return newId;
  };

  const nextProductCode = async () => {
    const codeResult = await client.query(
      `SELECT COALESCE(MAX(CAST(SUBSTRING(product_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
       FROM products WHERE shop_id = $1 AND product_code LIKE 'SP%'`,
      [shopId]
    );
    return 'SP' + codeResult.rows[0].next_number.toString();
  };

  if (options.categories) {
    const rows = await client.query('SELECT id FROM categories WHERE shop_id = $1 AND branch_id = $2', [shopId, sourceBranchId]);
    for (const row of rows.rows) await copyCategory(row.id);
  }

  if (options.ingredients) {
    const rows = await client.query('SELECT id FROM ingredients WHERE shop_id = $1 AND branch_id = $2', [shopId, sourceBranchId]);
    for (const row of rows.rows) await copyIngredient(row.id);
  }

  if (options.packaging_materials) {
    const rows = await client.query('SELECT id FROM packaging_materials WHERE shop_id = $1 AND branch_id = $2', [shopId, sourceBranchId]);
    for (const row of rows.rows) await copyMaterial(row.id);
  }

  if (options.products) {
    const products = await client.query('SELECT * FROM products WHERE shop_id = $1 AND branch_id = $2', [shopId, sourceBranchId]);
    for (const p of products.rows) {
      const newCategoryId = await copyCategory(p.category_id);
      const product_code = await nextProductCode();
      const newProductResult = await client.query(
        `INSERT INTO products (name, price, cost_price, description, image_url, category_id, shop_id, is_active, product_code, branch_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [p.name, p.price, p.cost_price, p.description, p.image_url, newCategoryId, shopId, p.is_active, product_code, targetBranchId]
      );
      const newProductId = newProductResult.rows[0].id;
      summary.products += 1;

      const variants = await client.query('SELECT * FROM product_variants WHERE product_id = $1', [p.id]);
      for (const v of variants.rows) {
        const newVariantResult = await client.query(
          `INSERT INTO product_variants (product_id, name, quantity, unit_id, price, cost_price, is_active)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [newProductId, v.name, v.quantity, v.unit_id, v.price, v.cost_price, v.is_active]
        );
        const newVariantId = newVariantResult.rows[0].id;

        const recipeResult = await client.query('SELECT * FROM recipes WHERE product_variant_id = $1', [v.id]);
        if (recipeResult.rows.length > 0) {
          const oldRecipe = recipeResult.rows[0];
          const newRecipeResult = await client.query(
            'INSERT INTO recipes (product_variant_id) VALUES ($1) RETURNING id',
            [newVariantId]
          );
          const newRecipeId = newRecipeResult.rows[0].id;

          const items = await client.query('SELECT * FROM recipe_ingredients WHERE recipe_id = $1', [oldRecipe.id]);
          for (const item of items.rows) {
            const newIngredientId = await copyIngredient(item.ingredient_id);
            await client.query(
              'INSERT INTO recipe_ingredients (recipe_id, ingredient_id, quantity, unit_id) VALUES ($1,$2,$3,$4)',
              [newRecipeId, newIngredientId, item.quantity, item.unit_id]
            );
          }
        }
      }
    }
  }

  return summary;
};

module.exports = { copyBranchData };
