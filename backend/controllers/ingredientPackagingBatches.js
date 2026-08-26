const db = require('../config/db');
const { getConversionFactor } = require('../utils/inventoryAllocation');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');

exports.getAllBatches = async (req, res, next) => {
  try {
    const { ingredient_id } = req.query;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['ipb.shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`ipb.branch_id = $${values.length}`);
    }
    if (ingredient_id) {
      values.push(ingredient_id);
      filters.push(`ipb.ingredient_id = $${values.length}`);
    }

    const result = await db.query(
      `SELECT ipb.*, i.name AS ingredient_name, u.symbol AS unit_symbol
       FROM ingredient_packaging_batches ipb
       JOIN ingredients i ON ipb.ingredient_id = i.id
       LEFT JOIN units u ON ipb.unit_id = u.id
       WHERE ${filters.join(' AND ')}
       ORDER BY ipb.created_at DESC`,
      values
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.createBatch = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { ingredient_id, quantity, quantity_per_pack, unit_id, expires_at } = req.body;
    const shop_id = req.user.shop_id;
    const created_by = req.user.id || null;

    if (!ingredient_id || !quantity || Number(quantity) <= 0) {
      return res.status(400).json({ error: 'ingredient_id và quantity (>0) là bắt buộc' });
    }
    if (!quantity_per_pack || Number(quantity_per_pack) <= 0) {
      return res.status(400).json({ error: 'Định lượng mỗi gói phải lớn hơn 0' });
    }
    if (!unit_id) {
      return res.status(400).json({ error: 'unit_id là bắt buộc' });
    }

    await client.query('BEGIN');

    const branch_id = await resolveBranchForWrite(req, client);

    const ingredientResult = await client.query(
      'SELECT id, name, unit_id, stock_quantity, avg_price FROM ingredients WHERE id = $1 AND shop_id = $2',
      [ingredient_id, shop_id]
    );
    if (ingredientResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Nguyên liệu không tồn tại hoặc không thuộc cửa hàng của bạn' });
    }
    const ingredient = ingredientResult.rows[0];

    const factor = await getConversionFactor(client, unit_id, ingredient.unit_id);
    const perPackInIngredientUnit = Number(quantity_per_pack) * factor;
    const totalNeeded = perPackInIngredientUnit * Number(quantity);

    if (Number(ingredient.stock_quantity) < totalNeeded) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Kho không đủ nguyên liệu để đóng gói',
        insufficient: [{
          ingredient_id: ingredient.id,
          ingredient_name: ingredient.name,
          needed_quantity: totalNeeded,
          stock_quantity: Number(ingredient.stock_quantity),
        }],
      });
    }

    // Deduct raw ingredient stock for the whole batch
    await client.query(
      'UPDATE ingredients SET stock_quantity = stock_quantity - $1 WHERE id = $2 AND shop_id = $3',
      [totalNeeded, ingredient_id, shop_id]
    );
    await client.query(
      `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id, branch_id)
       VALUES ($1, 'export', $2, $3, $4, $5)`,
      [ingredient_id, totalNeeded, `Đóng gói ${quantity} gói ${ingredient.name}`, shop_id, branch_id]
    );

    const unitCost = perPackInIngredientUnit * Number(ingredient.avg_price || 0);

    // Generate batch_code, same convention as PKG/DH/SP
    const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(batch_code FROM 5) AS INTEGER)), 0) + 1 AS next_number
                       FROM ingredient_packaging_batches WHERE shop_id = $1 AND batch_code LIKE 'IPKG%'`;
    const codeResult = await client.query(codeQuery, [shop_id]);
    const batch_code = 'IPKG' + codeResult.rows[0].next_number.toString();

    const batchResult = await client.query(
      `INSERT INTO ingredient_packaging_batches
         (batch_code, ingredient_id, quantity, remaining_quantity, quantity_per_pack, unit_id, unit_cost, shop_id, created_by, status, expires_at, branch_id)
       VALUES ($1, $2, $3, $3, $4, $5, $6, $7, $8, 'active', $9, $10) RETURNING *`,
      [batch_code, ingredient_id, Number(quantity), perPackInIngredientUnit, ingredient.unit_id, unitCost, shop_id, created_by, expires_at || null, branch_id]
    );
    const batch = batchResult.rows[0];

    await client.query(
      `INSERT INTO ingredient_packaging_logs (batch_id, order_id, change_type, quantity, note, shop_id, created_by, branch_id)
       VALUES ($1, NULL, 'import', $2, $3, $4, $5, $6)`,
      [batch.id, Number(quantity), `Đóng gói ${quantity} gói ${ingredient.name}`, shop_id, created_by, branch_id]
    );

    await client.query('COMMIT');
    res.status(201).json({ ...batch, ingredient_name: ingredient.name });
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
      `SELECT * FROM ingredient_packaging_batches WHERE ${batchFilters.join(' AND ')}`,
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

    const restoreQuantity = Number(batch.quantity_per_pack) * batch.quantity;
    await client.query(
      'UPDATE ingredients SET stock_quantity = stock_quantity + $1 WHERE id = $2 AND shop_id = $3',
      [restoreQuantity, batch.ingredient_id, shop_id]
    );
    await client.query(
      `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id, branch_id)
       VALUES ($1, 'adjust', $2, $3, $4, $5)`,
      [batch.ingredient_id, restoreQuantity, `Hoàn kho do xóa lô đóng gói nguyên liệu ${batch.batch_code}`, shop_id, batch.branch_id]
    );

    await client.query('DELETE FROM ingredient_packaging_logs WHERE batch_id = $1', [id]);
    await client.query('DELETE FROM ingredient_packaging_batches WHERE id = $1', [id]);

    await client.query('COMMIT');
    res.json({ message: 'Đã xóa lô đóng gói và hoàn kho nguyên liệu' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};
