const UNIT_TYPE_LABELS = { weight: 'khối lượng', volume: 'thể tích', unit: 'số lượng (cái/quả/...)' };
const describeUnitType = (type) => UNIT_TYPE_LABELS[type] || type;

// Get conversion factor from unit A to unit B (both must share the same base unit chain)
const getConversionFactor = async (client, fromUnitId, toUnitId) => {
  if (fromUnitId === toUnitId) return 1;

  const unitsResult = await client.query(
    `SELECT id, base_unit_id, conversion_factor, type, symbol
     FROM units
     WHERE id = $1 OR id = $2`,
    [fromUnitId, toUnitId]
  );

  const units = {};
  for (const unit of unitsResult.rows) {
    units[unit.id] = unit;
  }

  if (!units[fromUnitId] || !units[toUnitId]) {
    throw Object.assign(new Error('Không tìm thấy đơn vị đo trong hệ thống, vui lòng kiểm tra lại đơn vị đã chọn.'), { status: 400 });
  }

  if (units[fromUnitId].type !== units[toUnitId].type) {
    const err = new Error(
      `Đơn vị "${units[fromUnitId].symbol}" (${describeUnitType(units[fromUnitId].type)}) không thể quy đổi sang đơn vị "${units[toUnitId].symbol}" (${describeUnitType(units[toUnitId].type)}) vì đây là hai loại đơn vị khác nhau.`
    );
    err.status = 400;
    err.unitMismatch = true;
    throw err;
  }

  let fromBaseId = fromUnitId;
  const fromChain = [fromBaseId];
  while (units[fromBaseId] && units[fromBaseId].base_unit_id) {
    fromBaseId = units[fromBaseId].base_unit_id;
    fromChain.push(fromBaseId);
  }

  let toBaseId = toUnitId;
  const toChain = [toBaseId];
  while (units[toBaseId] && units[toBaseId].base_unit_id) {
    toBaseId = units[toBaseId].base_unit_id;
    toChain.push(toBaseId);
  }

  if (fromBaseId !== toBaseId) {
    throw Object.assign(new Error(`Đơn vị "${units[fromUnitId].symbol}" và "${units[toUnitId].symbol}" không quy đổi được cho nhau (khác hệ đơn vị gốc).`), { status: 400 });
  }

  let factor = 1;
  for (let i = 0; i < fromChain.length - 1; i++) {
    factor *= units[fromChain[i]].conversion_factor;
  }
  for (let i = 0; i < toChain.length - 1; i++) {
    factor /= units[toChain[i]].conversion_factor;
  }

  return factor;
};

// Same chain-walk logic as getConversionFactor, but synchronous against an in-memory units
// map (id -> {base_unit_id, conversion_factor, type}) instead of hitting the DB - lets bulk
// checks (e.g. computeStockSufficiencyForAllVariants) run in O(1) queries instead of O(n).
const getConversionFactorSync = (unitsById, fromUnitId, toUnitId) => {
  if (fromUnitId === toUnitId) return 1;
  const from = unitsById[fromUnitId];
  const to = unitsById[toUnitId];
  if (!from || !to || from.type !== to.type) return null;

  let fromBaseId = fromUnitId;
  const fromChain = [fromBaseId];
  while (unitsById[fromBaseId] && unitsById[fromBaseId].base_unit_id) {
    fromBaseId = unitsById[fromBaseId].base_unit_id;
    fromChain.push(fromBaseId);
  }
  let toBaseId = toUnitId;
  const toChain = [toBaseId];
  while (unitsById[toBaseId] && unitsById[toBaseId].base_unit_id) {
    toBaseId = unitsById[toBaseId].base_unit_id;
    toChain.push(toBaseId);
  }
  if (fromBaseId !== toBaseId) return null;

  let factor = 1;
  for (let i = 0; i < fromChain.length - 1; i++) factor *= unitsById[fromChain[i]].conversion_factor;
  for (let i = 0; i < toChain.length - 1; i++) factor /= unitsById[toChain[i]].conversion_factor;
  return factor;
};

// For every product variant in the shop that has a recipe, checks whether current ingredient
// stock covers making ONE unit of it right now - a lightweight "còn hàng / hết nguyên liệu"
// signal for the order-creation product picker (not a hard reservation; the real check with
// the actual order quantity still happens at "Xác nhận xử lý"). Variants with no recipe are
// omitted from the result (nothing to warn about).
// Tình trạng nguyên liệu của TỪNG biến thể, phục vụ ô chọn món khi lên đơn.
//
// Bản cũ chỉ trả về true/false và có hai điểm mù khiến người dùng bị đánh lừa:
//
//   1. Bỏ qua TÚI ĐÓNG GÓI SẴN. Khi lên đơn, hệ thống lấy từ túi có sẵn trước rồi
//      mới trừ nguyên liệu thô. Một món còn 10 túi nhưng hết nguyên liệu vẫn bán
//      được bình thường, thế mà bị báo "hết nguyên liệu".
//   2. Món CHƯA CÓ CÔNG THỨC không xuất hiện trong kết quả, nên giao diện không
//      phân biệt được "đủ nguyên liệu" với "không biết vì chưa khai báo".
//
// Trả về cho mỗi biến thể:
//   status            'ok' | 'low' | 'out' | 'no_recipe'
//   max_quantity      làm được tối đa bao nhiêu phần (túi sẵn + pha từ nguyên liệu)
//   packaged_available số túi đã đóng gói sẵn
//   shortages         danh sách nguyên liệu không đủ, kèm cần bao nhiêu / còn bao nhiêu
const computeVariantStockStatus = async (client, shop_id) => {
  const [recipeRows, unitsResult, variantsResult, batchesResult] = await Promise.all([
    client.query(
      `SELECT r.product_variant_id, ri.quantity AS recipe_quantity, ri.unit_id AS recipe_unit_id,
              i.id AS ingredient_id, i.name AS ingredient_name,
              i.stock_quantity, i.unit_id AS ingredient_unit_id,
              iu.symbol AS ingredient_unit_symbol
       FROM recipes r
       JOIN recipe_ingredients ri ON ri.recipe_id = r.id
       JOIN ingredients i ON i.id = ri.ingredient_id
       JOIN product_variants pv ON pv.id = r.product_variant_id
       JOIN products p ON p.id = pv.product_id
       LEFT JOIN units iu ON iu.id = i.unit_id
       WHERE p.shop_id = $1`,
      [shop_id]
    ),
    client.query('SELECT id, base_unit_id, conversion_factor, type, symbol FROM units'),
    client.query(
      `SELECT pv.id FROM product_variants pv
       JOIN products p ON p.id = pv.product_id
       WHERE p.shop_id = $1`,
      [shop_id]
    ),
    // Túi đóng gói sẵn - nguồn được dùng TRƯỚC khi đụng tới nguyên liệu thô.
    client.query(
      `SELECT product_variant_id, COALESCE(SUM(remaining_quantity), 0)::numeric AS available
       FROM packaging_batches
       WHERE shop_id = $1 AND status = 'active' AND remaining_quantity > 0
       GROUP BY product_variant_id`,
      [shop_id]
    ),
  ]);

  const unitsById = {};
  for (const u of unitsResult.rows) unitsById[u.id] = u;

  const packagedByVariant = {};
  for (const row of batchesResult.rows) {
    packagedByVariant[row.product_variant_id] = Number(row.available);
  }

  // Gom nguyên liệu theo biến thể
  const byVariant = {};
  for (const row of recipeRows.rows) {
    if (!byVariant[row.product_variant_id]) byVariant[row.product_variant_id] = [];
    byVariant[row.product_variant_id].push(row);
  }

  const result = {};
  for (const variant of variantsResult.rows) {
    const variantId = variant.id;
    const packaged = packagedByVariant[variantId] || 0;
    const ingredients = byVariant[variantId];

    if (!ingredients || ingredients.length === 0) {
      // Chưa khai báo công thức: bán vẫn được nhưng KHÔNG trừ kho và giá vốn ghi 0.
      // Phải nói thẳng ra thay vì im lặng coi như đủ hàng.
      result[variantId] = {
        status: 'no_recipe',
        max_quantity: null,
        packaged_available: packaged,
        shortages: [],
      };
      continue;
    }

    // Số phần pha được từ nguyên liệu thô = nút thắt cổ chai trong các nguyên liệu.
    let makeable = Infinity;
    const shortages = [];

    for (const row of ingredients) {
      const factor = getConversionFactorSync(unitsById, row.recipe_unit_id, row.ingredient_unit_id);
      // Đơn vị không quy đổi được thì lúc trừ kho cũng sẽ lỗi - coi như không làm được.
      const neededPerUnit = factor === null ? Infinity : Number(row.recipe_quantity) * factor;
      const stock = Number(row.stock_quantity) || 0;

      if (!isFinite(neededPerUnit) || neededPerUnit <= 0) {
        if (!isFinite(neededPerUnit)) {
          makeable = 0;
          shortages.push({
            ingredient_id: row.ingredient_id,
            ingredient_name: row.ingredient_name,
            needed: null,
            available: stock,
            unit: row.ingredient_unit_symbol || '',
            reason: 'Đơn vị trong công thức không quy đổi được sang đơn vị của nguyên liệu',
          });
        }
        continue;
      }

      const canMake = Math.floor(stock / neededPerUnit);
      if (canMake < makeable) makeable = canMake;

      if (stock < neededPerUnit) {
        shortages.push({
          ingredient_id: row.ingredient_id,
          ingredient_name: row.ingredient_name,
          needed: Number(neededPerUnit.toFixed(4)),
          available: Number(stock.toFixed(4)),
          unit: row.ingredient_unit_symbol || '',
        });
      }
    }

    if (!isFinite(makeable)) makeable = 0;
    const total = packaged + makeable;

    result[variantId] = {
      // 'low' để giao diện nhắc nhẹ khi sắp hết, trước khi thành 'out' và không bán được nữa.
      status: total <= 0 ? 'out' : (total <= 5 ? 'low' : 'ok'),
      max_quantity: total,
      packaged_available: packaged,
      // Còn túi sẵn thì vẫn bán được - không cần dọa người dùng bằng danh sách thiếu.
      shortages: total > 0 && packaged > 0 && makeable <= 0 ? [] : shortages,
    };
  }

  return result;
};

// Giữ lại dạng true/false cho những chỗ chỉ cần biết "bán được hay không".
const computeStockSufficiencyForAllVariants = async (client, shop_id) => {
  const status = await computeVariantStockStatus(client, shop_id);
  const sufficiency = {};
  for (const [variantId, info] of Object.entries(status)) {
    if (info.status === 'no_recipe') continue;
    sufficiency[variantId] = info.status !== 'out';
  }
  return sufficiency;
};

// Computes what a `quantity`-bag packaging batch would need from recipe_ingredients,
// without writing anything. Used for both the /preview endpoint and the real allocation.
const computeBatchIngredientPlan = async (client, { product_variant_id, shop_id, quantity }) => {
  const recipeResult = await client.query(
    `SELECT r.id FROM recipes r
     JOIN product_variants pv ON r.product_variant_id = pv.id
     WHERE r.product_variant_id = $1 AND pv.product_id IN (SELECT id FROM products WHERE shop_id = $2)`,
    [product_variant_id, shop_id]
  );
  if (recipeResult.rows.length === 0) {
    return { hasRecipe: false, items: [], unitCost: 0, sufficient: true };
  }
  const recipeId = recipeResult.rows[0].id;

  const ingredientsResult = await client.query(
    `SELECT ri.ingredient_id, ri.quantity AS recipe_quantity, ri.unit_id AS recipe_unit_id,
            i.name AS ingredient_name, i.stock_quantity, i.avg_price, i.unit_id AS ingredient_unit_id,
            u.symbol AS unit_symbol
     FROM recipe_ingredients ri
     JOIN ingredients i ON ri.ingredient_id = i.id
     LEFT JOIN units u ON ri.unit_id = u.id
     WHERE ri.recipe_id = $1`,
    [recipeId]
  );

  const items = [];
  let unitCost = 0; // cost for ONE bag
  let sufficient = true;

  for (const row of ingredientsResult.rows) {
    let factor;
    try {
      factor = await getConversionFactor(client, row.recipe_unit_id, row.ingredient_unit_id);
    } catch (err) {
      if (err.unitMismatch) {
        let productLabel = '';
        try {
          const variantResult = await client.query(
            `SELECT p.name AS product_name, pv.name AS variant_name
             FROM product_variants pv JOIN products p ON p.id = pv.product_id
             WHERE pv.id = $1`,
            [product_variant_id]
          );
          if (variantResult.rows.length > 0) {
            productLabel = ` (sản phẩm "${variantResult.rows[0].product_name} - ${variantResult.rows[0].variant_name}")`;
          }
        } catch (_) { /* best-effort context only */ }

        const detailErr = new Error(
          `Công thức${productLabel} khai báo sai đơn vị cho nguyên liệu "${row.ingredient_name}": ${err.message} ` +
          `Vui lòng vào trang Công thức để sửa lại đơn vị hoặc số lượng cho nguyên liệu "${row.ingredient_name}".`
        );
        detailErr.status = 400;
        throw detailErr;
      }
      throw err;
    }
    const neededPerBag = Number(row.recipe_quantity) * factor;
    const neededTotal = neededPerBag * quantity;
    const costPerBag = neededPerBag * Number(row.avg_price || 0);
    unitCost += costPerBag;

    const isSufficient = Number(row.stock_quantity) >= neededTotal;
    if (!isSufficient) sufficient = false;

    items.push({
      ingredient_id: row.ingredient_id,
      ingredient_name: row.ingredient_name,
      ingredient_unit_id: row.ingredient_unit_id,
      unit_symbol: row.unit_symbol,
      needed_per_bag: neededPerBag,
      needed_total: neededTotal,
      stock_quantity: Number(row.stock_quantity),
      cost_per_bag: costPerBag,
      sufficient: isSufficient,
    });
  }

  return { hasRecipe: true, recipeId, items, unitCost, sufficient };
};

// Consumes a product variant's recipe ingredients for `quantity` units: for each ingredient,
// pre-packaged ingredient batches (đóng gói theo nguyên liệu) FIFO/whole-packs-only first,
// then raw ingredient stock for the remainder. Mutates DB state (must run inside the caller's
// transaction) and writes the same packaging/inventory logs allocateInventoryForOrderItem
// always has, tagged by order_id/order_code so the existing order-cancellation reversal keeps
// working unchanged regardless of which caller triggered the deduction.
// Returns { cost, insufficient, consumptions } - consumptions is one row per
// ingredient x source_type actually drawn from, for callers that need an audit trail
// (e.g. inventory_export_items) beyond just the aggregate cost.
// Throws an Error with { status: 400, insufficient } attached when stock can't cover it.
const consumeRecipeIngredients = async (client, { product_variant_id, quantity, shop_id, branch_id, order_id, order_code, export_id }) => {
  const plan = await computeBatchIngredientPlan(client, { product_variant_id, shop_id, quantity });

  if (!plan.hasRecipe) {
    // Biến thể CHƯA có công thức: không có gì để trừ kho, và giá vốn bằng 0.
    //
    // Trước đây chỗ này lặng lẽ trả về 0 và mọi thứ đi tiếp như bình thường -
    // đơn vẫn chốt được, nhưng tồn kho KHÔNG hề giảm và lợi nhuận bị thổi lên
    // đúng bằng phần giá vốn lẽ ra phải trừ. Không ai biết cho tới khi kiểm kho
    // thấy lệch.
    //
    // Vẫn không chặn đơn (chặn thì quán không bán được hàng), nhưng phải BÁO RA
    // để bên gọi cảnh báo người dùng và chủ quán biết đường bổ sung công thức.
    return { cost: 0, insufficient: [], consumptions: [], missingRecipe: true };
  }

  let ingredientCost = 0;
  const insufficient = [];
  const consumptions = [];

  for (const item of plan.items) {
    if (item.needed_total <= 0) continue;
    let remaining = item.needed_total;
    let packagedQty = 0;
    let packagedCost = 0;

    // Tier: pre-packaged ingredient batches (đóng gói theo nguyên liệu), FIFO, whole packs only
    const ipBatches = await client.query(
      `SELECT * FROM ingredient_packaging_batches
       WHERE ingredient_id = $1 AND shop_id = $2
         AND status = 'active' AND remaining_quantity > 0
       ORDER BY packaged_at ASC
       FOR UPDATE`,
      [item.ingredient_id, shop_id]
    );

    for (const ipBatch of ipBatches.rows) {
      if (remaining <= 0) break;
      const perPack = Number(ipBatch.quantity_per_pack);
      if (perPack <= 0) continue;
      const packsToUse = Math.min(ipBatch.remaining_quantity, Math.floor(remaining / perPack));
      if (packsToUse <= 0) continue;

      await client.query(
        'UPDATE ingredient_packaging_batches SET remaining_quantity = remaining_quantity - $1 WHERE id = $2',
        [packsToUse, ipBatch.id]
      );
      await client.query(
        `INSERT INTO ingredient_packaging_logs (batch_id, order_id, change_type, quantity, note, shop_id, export_id, branch_id)
         VALUES ($1, $2, 'export', $3, $4, $5, $6, $7)`,
        [ipBatch.id, order_id, packsToUse, `Xuất gói nguyên liệu cho đơn ${order_code}`, shop_id, export_id || null, branch_id || null]
      );

      const batchCost = packsToUse * Number(ipBatch.unit_cost);
      ingredientCost += batchCost;
      packagedCost += batchCost;
      packagedQty += packsToUse * perPack;
      remaining -= packsToUse * perPack;
    }

    if (packagedQty > 0) {
      consumptions.push({
        ingredient_id: item.ingredient_id,
        ingredient_name: item.ingredient_name,
        ingredient_unit_id: item.ingredient_unit_id,
        source_type: 'ingredient_packaging',
        quantity: packagedQty,
        unit_cost: packagedCost / packagedQty,
        total_cost: packagedCost,
      });
    }

    // Tier: raw ingredient stock (kho nguyên liệu chế biến gốc) for whatever's left
    if (remaining > 0) {
      const freshStock = await client.query(
        'SELECT stock_quantity, avg_price FROM ingredients WHERE id = $1 AND shop_id = $2 FOR UPDATE',
        [item.ingredient_id, shop_id]
      );
      const stockRow = freshStock.rows[0];

      if (Number(stockRow.stock_quantity) < remaining) {
        insufficient.push({
          ingredient_id: item.ingredient_id,
          ingredient_name: item.ingredient_name,
          needed_quantity: remaining,
          stock_quantity: Number(stockRow.stock_quantity),
        });
        continue;
      }

      await client.query(
        'UPDATE ingredients SET stock_quantity = stock_quantity - $1 WHERE id = $2 AND shop_id = $3',
        [remaining, item.ingredient_id, shop_id]
      );
      await client.query(
        `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id, export_id, branch_id)
         VALUES ($1, 'export', $2, $3, $4, $5, $6)`,
        [item.ingredient_id, remaining, `Trừ kho do đơn hàng ${order_code}`, shop_id, export_id || null, branch_id || null]
      );
      const rawCost = remaining * Number(stockRow.avg_price || 0);
      ingredientCost += rawCost;
      consumptions.push({
        ingredient_id: item.ingredient_id,
        ingredient_name: item.ingredient_name,
        ingredient_unit_id: item.ingredient_unit_id,
        source_type: 'ingredient',
        quantity: remaining,
        unit_cost: Number(stockRow.avg_price || 0),
        total_cost: rawCost,
      });
    }
  }

  if (insufficient.length > 0) {
    const err = new Error('Kho không đủ nguyên liệu để lên đơn hàng');
    err.status = 400;
    err.insufficient = insufficient;
    throw err;
  }

  return { cost: ingredientCost, insufficient: [], consumptions };
};

// Allocates inventory for a single order item: consumes packaging batches FIFO first,
// then falls back to raw ingredients (via recipe, see consumeRecipeIngredients) for any
// shortfall. Mutates DB state (must run inside the caller's transaction) and returns the
// frozen cost_price for the item.
// Throws an Error with { status: 400, insufficient } attached when stock can't cover it.
const allocateInventoryForOrderItem = async (client, { product_variant_id, quantity, shop_id, branch_id, order_id, order_code }) => {
  let stillNeeded = quantity;
  let bagCost = 0;

  const batchesResult = await client.query(
    `SELECT * FROM packaging_batches
     WHERE product_variant_id = $1 AND shop_id = $2
       AND status = 'active' AND remaining_quantity > 0
     ORDER BY created_at ASC
     FOR UPDATE`,
    [product_variant_id, shop_id]
  );

  for (const batch of batchesResult.rows) {
    if (stillNeeded <= 0) break;
    const used = Math.min(batch.remaining_quantity, stillNeeded);
    if (used <= 0) continue;

    await client.query(
      'UPDATE packaging_batches SET remaining_quantity = remaining_quantity - $1 WHERE id = $2',
      [used, batch.id]
    );
    await client.query(
      `INSERT INTO packaging_logs (packaging_batch_id, order_id, change_type, quantity, note, shop_id, branch_id)
       VALUES ($1, $2, 'export', $3, $4, $5, $6)`,
      [batch.id, order_id, used, `Xuất túi cho đơn ${order_code}`, shop_id, branch_id || null]
    );

    bagCost += used * Number(batch.unit_cost);
    stillNeeded -= used;
  }

  if (stillNeeded <= 0) {
    return { cost_price: Math.round(bagCost), missingRecipe: false };
  }

  const { cost: ingredientCost, missingRecipe } = await consumeRecipeIngredients(client, {
    product_variant_id, quantity: stillNeeded, shop_id, branch_id, order_id, order_code,
  });

  // order_items.cost_price is an INTEGER column (VND has no sub-unit), but avg_price/
  // conversion factors are FLOAT, so the raw sum is almost always fractional - round here,
  // the single place every caller's cost_price ultimately comes from.
  return { cost_price: Math.round(bagCost + ingredientCost), missingRecipe: !!missingRecipe };
};

// Deducts the packaging materials (vật tư - cups, boxes, bags, ...) a product variant's
// bill-of-materials (product_packaging_materials) declares it needs, scaled by quantity.
// Optional lines (is_required = false) are skipped rather than blocking the order when
// stock is short; required lines that are short are collected into `insufficient` (same
// shape as allocateInventoryForOrderItem's, so callers/UI can handle both uniformly).
const consumeProductPackagingMaterials = async (client, { product_variant_id, quantity, shop_id, order_code }) => {
  const bomResult = await client.query(
    `SELECT ppm.packaging_material_id, ppm.quantity AS bom_quantity, ppm.unit_id AS bom_unit_id, ppm.is_required,
            pm.name AS material_name, pm.stock_quantity, pm.avg_price, pm.unit_id AS material_unit_id
     FROM product_packaging_materials ppm
     JOIN packaging_materials pm ON pm.id = ppm.packaging_material_id AND pm.shop_id = $2
     WHERE ppm.product_variant_id = $1`,
    [product_variant_id, shop_id]
  );

  let cost = 0;
  const insufficient = [];
  const consumptions = [];

  for (const row of bomResult.rows) {
    const factor = await getConversionFactor(client, row.bom_unit_id, row.material_unit_id);
    const needed = Number(row.bom_quantity) * factor * quantity;
    if (needed <= 0) continue;

    const matResult = await client.query(
      'SELECT stock_quantity, avg_price FROM packaging_materials WHERE id = $1 AND shop_id = $2 FOR UPDATE',
      [row.packaging_material_id, shop_id]
    );
    const mat = matResult.rows[0];
    const currentStock = Number(mat.stock_quantity);

    if (currentStock < needed) {
      if (row.is_required) {
        insufficient.push({
          packaging_material_id: row.packaging_material_id,
          ingredient_name: row.material_name,
          needed_quantity: needed,
          stock_quantity: currentStock,
        });
      }
      continue;
    }

    await client.query(
      'UPDATE packaging_materials SET stock_quantity = stock_quantity - $1 WHERE id = $2 AND shop_id = $3',
      [needed, row.packaging_material_id, shop_id]
    );
    await client.query(
      `INSERT INTO packaging_material_logs (packaging_material_id, change_type, quantity, note, shop_id)
       VALUES ($1, 'export', $2, $3, $4)`,
      [row.packaging_material_id, needed, `Trừ vật tư cho đơn ${order_code}`, shop_id]
    );
    const lineCost = needed * Number(mat.avg_price || 0);
    cost += lineCost;
    consumptions.push({
      packaging_material_id: row.packaging_material_id,
      material_name: row.material_name,
      material_unit_id: row.material_unit_id,
      quantity: needed,
      unit_cost: Number(mat.avg_price || 0),
      total_cost: lineCost,
    });
  }

  if (insufficient.length > 0) {
    const err = new Error('Kho vật tư không đủ để xử lý đơn hàng');
    err.status = 400;
    err.insufficient = insufficient;
    throw err;
  }

  return { cost: Math.round(cost), consumptions };
};

module.exports = {
  getConversionFactor,
  computeBatchIngredientPlan,
  computeStockSufficiencyForAllVariants,
  computeVariantStockStatus,
  consumeRecipeIngredients,
  allocateInventoryForOrderItem,
  consumeProductPackagingMaterials,
};
