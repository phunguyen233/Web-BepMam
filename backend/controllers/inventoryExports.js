const db = require('../config/db');
const { getConversionFactor, consumeRecipeIngredients, consumeProductPackagingMaterials } = require('../utils/inventoryAllocation');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');

const EXPORT_TYPES = ['manual', 'order', 'damage', 'expired', 'adjust', 'production', 'other'];
const EXPORT_REASONS = ['normal', 'expired', 'damaged', 'lost', 'adjust', 'other'];

const attachItems = async (exportRows) => {
  return Promise.all(
    exportRows.map(async (exp) => {
      const itemsResult = await db.query(
        `SELECT ei.*, i.name AS ingredient_name, pm.name AS packaging_material_name, u.symbol AS unit_symbol
         FROM inventory_export_items ei
         LEFT JOIN ingredients i ON ei.ingredient_id = i.id
         LEFT JOIN packaging_materials pm ON ei.packaging_material_id = pm.id
         LEFT JOIN units u ON ei.unit_id = u.id
         WHERE ei.export_id = $1
         ORDER BY ei.id`,
        [exp.id]
      );
      return { ...exp, items: itemsResult.rows };
    })
  );
};

const nextExportCode = async (client, shop_id) => {
  const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(export_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
                     FROM inventory_exports WHERE shop_id = $1 AND export_code LIKE 'XK%'`;
  const codeResult = await client.query(codeQuery, [shop_id]);
  return 'XK' + codeResult.rows[0].next_number.toString();
};

exports.getAllExports = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['e.shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`e.branch_id = $${values.length}`);
    }

    const result = await db.query(
      `SELECT e.*, u.name AS created_by_name, o.order_code
       FROM inventory_exports e
       LEFT JOIN users u ON u.id = e.created_by
       LEFT JOIN orders o ON o.id = e.order_id
       WHERE ${filters.join(' AND ')}
       ORDER BY e.created_at DESC`,
      values
    );
    res.json(await attachItems(result.rows));
  } catch (error) {
    next(error);
  }
};

exports.getExportById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['e.id = $1', 'e.shop_id = $2'];
    const values = [id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`e.branch_id = $${values.length}`);
    }

    const result = await db.query(
      `SELECT e.*, u.name AS created_by_name, o.order_code
       FROM inventory_exports e
       LEFT JOIN users u ON u.id = e.created_by
       LEFT JOIN orders o ON o.id = e.order_id
       WHERE ${filters.join(' AND ')}`,
      values
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu xuất kho' });
    }
    const [withItems] = await attachItems(result.rows);
    res.json(withItems);
  } catch (error) {
    next(error);
  }
};

// Records one inventory_export_items row per (ingredient/material, source_type) consumption,
// after consumeRecipeIngredients/consumeProductPackagingMaterials already mutated stock.
const insertExportItemsFromConsumptions = async (client, { export_id, ingredientConsumptions, materialConsumptions }) => {
  const inserted = [];
  for (const c of ingredientConsumptions) {
    const itemResult = await client.query(
      `INSERT INTO inventory_export_items
        (export_id, ingredient_id, source_type, quantity, unit_id, base_quantity, unit_cost, total_cost, export_reason)
       VALUES ($1,$2,$3,$4,$5,$4,$6,$7,'normal') RETURNING *`,
      [export_id, c.ingredient_id, c.source_type, c.quantity, c.ingredient_unit_id, c.unit_cost, c.total_cost]
    );
    inserted.push({ ...itemResult.rows[0], ingredient_name: c.ingredient_name });
  }
  for (const c of materialConsumptions) {
    const itemResult = await client.query(
      `INSERT INTO inventory_export_items
        (export_id, packaging_material_id, source_type, quantity, unit_id, base_quantity, unit_cost, total_cost, export_reason)
       VALUES ($1,$2,'packaging_material',$3,$4,$3,$5,$6,'normal') RETURNING *`,
      [export_id, c.packaging_material_id, c.quantity, c.material_unit_id, c.unit_cost, c.total_cost]
    );
    inserted.push({ ...itemResult.rows[0], packaging_material_name: c.material_name });
  }
  return inserted;
};

// Xuất kho theo đơn hàng: staff picks an order + which of its product lines to export.
// For each selected line, deducts that product's recipe ingredients (pre-packaged ingredient
// batches first, then raw stock - no whole-product packaging_batches tier here, matching the
// simpler two-tier flow the export page is for) and its packaging-materials BOM, exactly like
// order fulfillment does, and logs it under the same order_id/order_code convention so the
// existing order-cancellation reversal (reverseInventoryForOrder) also cleans this up correctly
// if the order later gets cancelled from 'shipping'.
const createOrderExport = async (req, res, client) => {
  const shop_id = req.user.shop_id;
  const created_by = req.user.id;
  const { order_id, reason, note, order_items: requestedLines } = req.body;

  if (!order_id) {
    throw Object.assign(new Error('Vui lòng chọn đơn hàng'), { status: 400 });
  }
  if (!Array.isArray(requestedLines) || requestedLines.length === 0) {
    throw Object.assign(new Error('Vui lòng chọn ít nhất một sản phẩm của đơn hàng để xuất kho'), { status: 400 });
  }

  const orderResult = await client.query('SELECT * FROM orders WHERE id = $1 AND shop_id = $2', [order_id, shop_id]);
  if (orderResult.rows.length === 0) {
    throw Object.assign(new Error('Không tìm thấy đơn hàng'), { status: 400 });
  }
  const order = orderResult.rows[0];
  if (order.status === 'cancelled') {
    throw Object.assign(new Error('Đơn hàng đã bị hủy, không thể xuất kho'), { status: 400 });
  }

  // Belongs to the same branch as the order it's exporting for, not whatever branch the
  // admin currently has selected - an export must stay attributed to the order's own branch.
  const branch_id = order.branch_id;

  const export_code = await nextExportCode(client, shop_id);
  const exportResult = await client.query(
    `INSERT INTO inventory_exports (export_code, shop_id, order_id, export_type, reason, note, created_by, branch_id)
     VALUES ($1,$2,$3,'order',$4,$5,$6,$7) RETURNING *`,
    [export_code, shop_id, order_id, reason || null, note || null, created_by, branch_id]
  );
  const exportRow = exportResult.rows[0];

  const ingredientConsumptions = [];
  const materialConsumptions = [];

  for (const line of requestedLines) {
    const qty = Number(line.quantity);
    if (!line.order_item_id || !qty || qty <= 0) {
      throw Object.assign(new Error('Vui lòng chọn sản phẩm và số lượng hợp lệ để xuất kho'), { status: 400 });
    }

    const orderItemResult = await client.query(
      `SELECT oi.*, p.name AS product_name, pv.name AS variant_name
       FROM order_items oi
       JOIN product_variants pv ON pv.id = oi.product_variant_id
       JOIN products p ON p.id = oi.product_id
       WHERE oi.id = $1 AND oi.order_id = $2`,
      [line.order_item_id, order_id]
    );
    if (orderItemResult.rows.length === 0) {
      throw Object.assign(new Error('Sản phẩm không thuộc đơn hàng đã chọn'), { status: 400 });
    }
    const orderItem = orderItemResult.rows[0];
    if (qty > orderItem.quantity) {
      throw Object.assign(new Error(`Số lượng xuất kho cho "${orderItem.product_name} - ${orderItem.variant_name}" vượt quá số lượng đã đặt (${orderItem.quantity})`), { status: 400 });
    }

    const ingredientResult = await consumeRecipeIngredients(client, {
      product_variant_id: orderItem.product_variant_id,
      quantity: qty,
      shop_id,
      branch_id,
      order_id,
      order_code: order.order_code,
      export_id: exportRow.id,
    });
    ingredientConsumptions.push(...ingredientResult.consumptions);

    const materialResult = await consumeProductPackagingMaterials(client, {
      product_variant_id: orderItem.product_variant_id,
      quantity: qty,
      shop_id,
      order_code: order.order_code,
    });
    materialConsumptions.push(...(materialResult.consumptions || []));
  }

  const insertedItems = await insertExportItemsFromConsumptions(client, { export_id: exportRow.id, ingredientConsumptions, materialConsumptions });
  return { ...exportRow, order_code: order.order_code, items: insertedItems };
};

const createManualExport = async (req, res, client) => {
  const shop_id = req.user.shop_id;
  const created_by = req.user.id;
  const { export_type, reason, note, items } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    throw Object.assign(new Error('Phiếu xuất phải có ít nhất một dòng nguyên liệu hoặc vật tư'), { status: 400 });
  }

  const branch_id = await resolveBranchForWrite(req, client);

  const export_code = await nextExportCode(client, shop_id);
  const exportResult = await client.query(
    `INSERT INTO inventory_exports (export_code, shop_id, export_type, reason, note, created_by, branch_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [export_code, shop_id, export_type, reason || null, note || null, created_by, branch_id]
  );
  const exportRow = exportResult.rows[0];

  const insertedItems = [];
  for (const line of items) {
    const { source_type, ingredient_id, packaging_material_id, quantity, unit_id, export_reason, note: lineNote } = line;

    if (source_type !== 'ingredient' && source_type !== 'packaging_material') {
      throw Object.assign(new Error('Loại nguồn xuất không hợp lệ'), { status: 400 });
    }
    const qty = Number(quantity);
    if (!qty || qty <= 0) {
      throw Object.assign(new Error('Số lượng xuất phải lớn hơn 0'), { status: 400 });
    }
    if (export_reason && !EXPORT_REASONS.includes(export_reason)) {
      throw Object.assign(new Error('Lý do xuất không hợp lệ'), { status: 400 });
    }

    const isIngredient = source_type === 'ingredient';
    const stockTable = isIngredient ? 'ingredients' : 'packaging_materials';
    const idValue = isIngredient ? ingredient_id : packaging_material_id;
    if (!idValue) {
      throw Object.assign(new Error(isIngredient ? 'Vui lòng chọn nguyên liệu' : 'Vui lòng chọn vật tư'), { status: 400 });
    }

    const stockResult = await client.query(
      `SELECT id, name, stock_quantity, avg_price, unit_id FROM ${stockTable} WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [idValue, shop_id]
    );
    if (stockResult.rows.length === 0) {
      throw Object.assign(new Error(isIngredient ? 'Nguyên liệu không tồn tại' : 'Vật tư không tồn tại'), { status: 400 });
    }
    const stockRow = stockResult.rows[0];

    const factor = await getConversionFactor(client, unit_id, stockRow.unit_id);
    const baseQuantity = qty * factor;

    if (Number(stockRow.stock_quantity) < baseQuantity) {
      const err = new Error(`Kho không đủ để xuất "${stockRow.name}" (còn ${stockRow.stock_quantity}, cần ${baseQuantity})`);
      err.status = 400;
      err.insufficient = [{
        ingredient_id: isIngredient ? idValue : undefined,
        packaging_material_id: !isIngredient ? idValue : undefined,
        ingredient_name: stockRow.name,
        needed_quantity: baseQuantity,
        stock_quantity: Number(stockRow.stock_quantity),
      }];
      throw err;
    }

    const unitCost = Number(stockRow.avg_price || 0);
    const totalCost = baseQuantity * unitCost;

    await client.query(`UPDATE ${stockTable} SET stock_quantity = stock_quantity - $1 WHERE id = $2`, [baseQuantity, idValue]);

    const itemResult = await client.query(
      `INSERT INTO inventory_export_items
        (export_id, ingredient_id, packaging_material_id, source_type, quantity, unit_id, base_quantity, unit_cost, total_cost, export_reason, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        exportRow.id,
        isIngredient ? idValue : null,
        !isIngredient ? idValue : null,
        source_type, qty, unit_id, baseQuantity, unitCost, totalCost,
        export_reason || 'normal', lineNote || null,
      ]
    );
    insertedItems.push({ ...itemResult.rows[0], ingredient_name: isIngredient ? stockRow.name : null, packaging_material_name: !isIngredient ? stockRow.name : null });

    const logNote = lineNote || note || `Xuất kho - phiếu ${export_code}`;
    if (isIngredient) {
      await client.query(
        `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id, export_id, branch_id)
         VALUES ($1, 'export', $2, $3, $4, $5, $6)`,
        [idValue, baseQuantity, logNote, shop_id, exportRow.id, branch_id]
      );
    } else {
      await client.query(
        `INSERT INTO packaging_material_logs (packaging_material_id, change_type, quantity, note, shop_id)
         VALUES ($1, 'export', $2, $3, $4)`,
        [idValue, baseQuantity, logNote, shop_id]
      );
    }
  }

  return { ...exportRow, items: insertedItems };
};

exports.createExport = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { export_type } = req.body;
    if (!EXPORT_TYPES.includes(export_type)) {
      return res.status(400).json({ error: 'Loại phiếu xuất không hợp lệ' });
    }

    await client.query('BEGIN');
    const result = export_type === 'order'
      ? await createOrderExport(req, res, client)
      : await createManualExport(req, res, client);
    await client.query('COMMIT');
    res.status(201).json(result);
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.status) {
      return res.status(error.status).json({ error: error.message, insufficient: error.insufficient });
    }
    next(error);
  } finally {
    client.release();
  }
};

exports.deleteExport = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');
    const branch_id = await getEffectiveBranchId(req);
    const exportFilters = ['id = $1', 'shop_id = $2'];
    const exportValues = [id, shop_id];
    if (branch_id) {
      exportValues.push(branch_id);
      exportFilters.push(`branch_id = $${exportValues.length}`);
    }
    const exportCheck = await client.query(`SELECT * FROM inventory_exports WHERE ${exportFilters.join(' AND ')}`, exportValues);
    if (exportCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy phiếu xuất kho' });
    }

    const itemsResult = await client.query('SELECT * FROM inventory_export_items WHERE export_id = $1', [id]);
    for (const item of itemsResult.rows) {
      // 'ingredient' and 'ingredient_packaging' both restore to the ingredient's raw stock -
      // this schema has no per-batch attribution (no inventory_export_ingredient_batches
      // table), so an "ingredient_packaging" consumption can't be restored to the exact pack
      // it came from; restoring to raw stock keeps the total quantity correct.
      if ((item.source_type === 'ingredient' || item.source_type === 'ingredient_packaging') && item.ingredient_id) {
        await client.query(
          'UPDATE ingredients SET stock_quantity = stock_quantity + $1 WHERE id = $2 AND shop_id = $3',
          [item.base_quantity, item.ingredient_id, shop_id]
        );
      } else if (item.source_type === 'packaging_material' && item.packaging_material_id) {
        await client.query(
          'UPDATE packaging_materials SET stock_quantity = stock_quantity + $1 WHERE id = $2 AND shop_id = $3',
          [item.base_quantity, item.packaging_material_id, shop_id]
        );
      }
    }

    // For order-type exports, also remove the underlying inventory_logs / ingredient_packaging_logs
    // rows this export created (both carry export_id) - otherwise a later order cancellation
    // (reverseInventoryForOrder, which matches by order_id/note) would find them again and
    // double-credit the stock this delete already restored. packaging_material_logs has no
    // export_id column to target precisely, so that portion's log trail is left as-is; the
    // stock_quantity itself is still correctly restored above.
    if (exportCheck.rows[0].export_type === 'order') {
      await client.query('DELETE FROM inventory_logs WHERE export_id = $1', [id]);
      await client.query('DELETE FROM ingredient_packaging_logs WHERE export_id = $1', [id]);
    }

    await client.query('DELETE FROM inventory_export_items WHERE export_id = $1', [id]);
    await client.query('DELETE FROM inventory_exports WHERE id = $1', [id]);

    await client.query('COMMIT');
    res.json({ message: 'Đã xóa phiếu xuất kho và hoàn lại tồn kho' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};
