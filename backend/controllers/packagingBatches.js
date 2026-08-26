const db = require('../config/db');
const { computeBatchIngredientPlan } = require('../utils/inventoryAllocation');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');

exports.getAllBatches = async (req, res, next) => {
  try {
    const { product_variant_id } = req.query;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['pb.shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`pb.branch_id = $${values.length}`);
    }
    if (product_variant_id) {
      values.push(product_variant_id);
      filters.push(`pb.product_variant_id = $${values.length}`);
    }

    const result = await db.query(
      `SELECT pb.*, p.name AS product_name, pv.name AS variant_name, pv.quantity AS variant_quantity, pv.unit_id, u.symbol AS unit_symbol
       FROM packaging_batches pb
       JOIN product_variants pv ON pb.product_variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       LEFT JOIN units u ON u.id = pv.unit_id
       WHERE ${filters.join(' AND ')}
       ORDER BY pb.created_at DESC`,
      values
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.previewBatch = async (req, res, next) => {
  try {
    const { product_variant_id, quantity } = req.body;
    const shop_id = req.user.shop_id;

    if (!product_variant_id || !quantity || Number(quantity) <= 0) {
      return res.status(400).json({ error: 'product_variant_id và quantity (>0) là bắt buộc' });
    }

    const result = await computeBatchIngredientPlan(db, { product_variant_id, shop_id, quantity: Number(quantity) });

    if (!result.hasRecipe) {
      return res.status(400).json({ error: 'Sản phẩm chưa có công thức, không thể đóng gói' });
    }

    res.json(result);
  } catch (error) {
    next(error);
  }
};

exports.createBatch = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { product_variant_id, quantity, note, packaging_materials } = req.body;
    const shop_id = req.user.shop_id;

    if (!product_variant_id || !quantity || Number(quantity) <= 0) {
      return res.status(400).json({ error: 'product_variant_id và quantity (>0) là bắt buộc' });
    }

    await client.query('BEGIN');

    const branch_id = await resolveBranchForWrite(req, client);
    const plan = await computeBatchIngredientPlan(client, { product_variant_id, shop_id, quantity: Number(quantity) });

    if (!plan.hasRecipe) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Sản phẩm chưa có công thức, không thể đóng gói' });
    }
    if (!plan.sufficient) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Kho không đủ nguyên liệu để đóng gói',
        insufficient: plan.items.filter((i) => !i.sufficient),
      });
    }

    // Validate the accompanying packaging materials (túi, hộp, băng keo...) up front,
    // before any stock gets mutated, same as the ingredient plan above - a batch that
    // fails partway through would otherwise leave ingredients deducted with nothing to show for it.
    const requestedMaterialLines = Array.isArray(packaging_materials)
      ? packaging_materials.filter((l) => l.packaging_material_id && Number(l.quantity) > 0)
      : [];
    const materialLines = [];
    const insufficientMaterials = [];
    for (const line of requestedMaterialLines) {
      const qty = Number(line.quantity);
      const matResult = await client.query(
        'SELECT id, name, stock_quantity, avg_price FROM packaging_materials WHERE id = $1 AND shop_id = $2 FOR UPDATE',
        [line.packaging_material_id, shop_id]
      );
      if (matResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Vật tư không tồn tại' });
      }
      const mat = matResult.rows[0];
      if (Number(mat.stock_quantity) < qty) {
        insufficientMaterials.push({
          packaging_material_id: mat.id,
          ingredient_name: mat.name,
          needed_quantity: qty,
          stock_quantity: Number(mat.stock_quantity),
        });
        continue;
      }
      materialLines.push({ id: mat.id, name: mat.name, avg_price: Number(mat.avg_price || 0), qty });
    }
    if (insufficientMaterials.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Kho vật tư không đủ để đóng gói',
        insufficient: insufficientMaterials,
      });
    }

    // Look up variant name for logging/batch_code purposes
    const variantResult = await client.query(
      `SELECT pv.name AS variant_name, p.name AS product_name
       FROM product_variants pv JOIN products p ON pv.product_id = p.id
       WHERE pv.id = $1 AND p.shop_id = $2`,
      [product_variant_id, shop_id]
    );
    if (variantResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy biến thể sản phẩm' });
    }
    const { variant_name, product_name } = variantResult.rows[0];

    // Deduct raw ingredients for the whole batch
    for (const item of plan.items) {
      await client.query(
        'UPDATE ingredients SET stock_quantity = stock_quantity - $1 WHERE id = $2 AND shop_id = $3',
        [item.needed_total, item.ingredient_id, shop_id]
      );
      await client.query(
        `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id, branch_id)
         VALUES ($1, 'export', $2, $3, $4, $5)`,
        [item.ingredient_id, item.needed_total, `Đóng gói ${quantity} túi ${product_name} - ${variant_name}`, shop_id, branch_id]
      );
    }

    // Generate batch_code, same convention as product_code/order_code
    const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(batch_code FROM 4) AS INTEGER)), 0) + 1 AS next_number
                       FROM packaging_batches WHERE shop_id = $1 AND batch_code LIKE 'PKG%'`;
    const codeResult = await client.query(codeQuery, [shop_id]);
    const batch_code = 'PKG' + codeResult.rows[0].next_number.toString();

    // A bag's real cost includes whatever packaging materials went into it, not just the
    // recipe ingredients - fold the materials' total cost (spread evenly per bag) in too.
    const materialsCostTotal = materialLines.reduce((sum, m) => sum + m.qty * m.avg_price, 0);
    const unitCost = plan.unitCost + materialsCostTotal / Number(quantity);

    // packaging_batches.unit_cost is INTEGER but the cost above is derived from FLOAT
    // avg_price columns, so it's almost always fractional - round it (VND has no sub-unit anyway).
    const batchResult = await client.query(
      `INSERT INTO packaging_batches (batch_code, product_variant_id, quantity, remaining_quantity, unit_cost, shop_id, status, branch_id)
       VALUES ($1, $2, $3, $3, $4, $5, 'active', $6) RETURNING *`,
      [batch_code, product_variant_id, Number(quantity), Math.round(unitCost), shop_id, branch_id]
    );
    const batch = batchResult.rows[0];

    for (const item of plan.items) {
      await client.query(
        `INSERT INTO packaging_batch_items (packaging_batch_id, ingredient_id, quantity, unit_id, unit_cost, total_cost)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [batch.id, item.ingredient_id, item.needed_per_bag, item.ingredient_unit_id, item.cost_per_bag]
      );
    }

    // Deduct the packaging materials used for this whole batch and attribute each
    // deduction back to this batch (packaging_batch_id) so deleting it can restore them.
    for (const mat of materialLines) {
      await client.query(
        'UPDATE packaging_materials SET stock_quantity = stock_quantity - $1 WHERE id = $2 AND shop_id = $3',
        [mat.qty, mat.id, shop_id]
      );
      await client.query(
        `INSERT INTO packaging_material_logs (packaging_material_id, change_type, quantity, note, shop_id, packaging_batch_id)
         VALUES ($1, 'export', $2, $3, $4, $5)`,
        [mat.id, mat.qty, `Đóng gói ${quantity} túi ${product_name} - ${variant_name}`, shop_id, batch.id]
      );
    }

    await client.query(
      `INSERT INTO packaging_logs (packaging_batch_id, order_id, change_type, quantity, note, shop_id, branch_id)
       VALUES ($1, NULL, 'import', $2, $3, $4, $5)`,
      [batch.id, Number(quantity), note || `Đóng gói ${quantity} túi ${product_name} - ${variant_name}`, shop_id, branch_id]
    );

    await client.query('COMMIT');
    res.status(201).json({ ...batch, product_name, variant_name });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};

exports.deleteBatch = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');

    const branch_id = await getEffectiveBranchId(req);
    const batchFilters = ['id = $1', 'shop_id = $2'];
    const batchValues = [id, shop_id];
    if (branch_id) {
      batchValues.push(branch_id);
      batchFilters.push(`branch_id = $${batchValues.length}`);
    }
    const batchResult = await client.query(
      `SELECT * FROM packaging_batches WHERE ${batchFilters.join(' AND ')}`,
      batchValues
    );
    if (batchResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy lô đóng gói' });
    }
    const batch = batchResult.rows[0];

    if (batch.remaining_quantity !== batch.quantity) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Đã có đơn hàng dùng lô này, không thể xóa' });
    }

    const itemsResult = await client.query(
      'SELECT * FROM packaging_batch_items WHERE packaging_batch_id = $1',
      [id]
    );

    for (const item of itemsResult.rows) {
      const restoreQuantity = item.quantity * batch.quantity;
      await client.query(
        'UPDATE ingredients SET stock_quantity = stock_quantity + $1 WHERE id = $2 AND shop_id = $3',
        [restoreQuantity, item.ingredient_id, shop_id]
      );
      await client.query(
        `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id, branch_id)
         VALUES ($1, 'adjust', $2, $3, $4, $5)`,
        [item.ingredient_id, restoreQuantity, `Hoàn kho do xóa lô đóng gói ${batch.batch_code}`, shop_id, batch.branch_id]
      );
    }

    const materialLogsResult = await client.query(
      `SELECT * FROM packaging_material_logs WHERE packaging_batch_id = $1 AND change_type = 'export'`,
      [id]
    );
    for (const log of materialLogsResult.rows) {
      await client.query(
        'UPDATE packaging_materials SET stock_quantity = stock_quantity + $1 WHERE id = $2 AND shop_id = $3',
        [log.quantity, log.packaging_material_id, shop_id]
      );
      await client.query(
        `INSERT INTO packaging_material_logs (packaging_material_id, change_type, quantity, note, shop_id)
         VALUES ($1, 'import', $2, $3, $4)`,
        [log.packaging_material_id, log.quantity, `Hoàn vật tư do xóa lô đóng gói ${batch.batch_code}`, shop_id]
      );
    }
    await client.query('DELETE FROM packaging_material_logs WHERE packaging_batch_id = $1', [id]);

    await client.query('DELETE FROM packaging_logs WHERE packaging_batch_id = $1', [id]);
    await client.query('DELETE FROM packaging_batch_items WHERE packaging_batch_id = $1', [id]);
    await client.query('DELETE FROM packaging_batches WHERE id = $1', [id]);

    await client.query('COMMIT');
    res.json({ message: 'Đã xóa lô đóng gói và hoàn kho nguyên liệu, vật tư' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};
