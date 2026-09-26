const db = require('../config/db');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');
const { wantsPaging, parsePaging, withPaging, stripTotal } = require('../utils/pagination');

// avg_price is the weighted-average PURCHASE price across the ingredient's full
// inventory_imports history (not just currently-held stock) - recomputed from scratch
// every time an import is created/edited/deleted so it's always correct and idempotent.
const recalculateIngredientAvgPrice = async (client, ingredientId) => {
  const result = await client.query(
    `SELECT COALESCE(
       SUM(ii.quantity * u.conversion_factor * ii.import_price) / NULLIF(SUM(ii.quantity * u.conversion_factor), 0),
       0
     ) AS avg_price
     FROM inventory_imports ii
     JOIN units u ON u.id = ii.unit_id
     WHERE ii.ingredient_id = $1`,
    [ingredientId]
  );
  const avgPrice = Number(result.rows[0].avg_price) || 0;
  await client.query('UPDATE ingredients SET avg_price = $1 WHERE id = $2', [avgPrice, ingredientId]);
  return avgPrice;
};

exports.getAllInventoryImports = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['ii.shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`ii.branch_id = $${values.length}`);
    }

    // Tìm theo tên nguyên liệu, làm ở server.
    const search = String(req.query.q || '').trim();
    if (search) {
      values.push(`%${search}%`);
      filters.push(`i.name ILIKE $${values.length}`);
    }

    const paging = wantsPaging(req) ? parsePaging(req) : null;
    // Phiếu nhập mới nhất lên đầu khi phân trang - trang 1 phải là những gì vừa
    // nhập, chứ không phải phiếu từ ngày khai trương như thứ tự theo id tăng dần.
    const baseQuery = `
      SELECT ii.*, i.name AS ingredient_name, u.symbol AS unit_symbol${paging ? ', COUNT(*) OVER()::INT AS total_count' : ''}
      FROM inventory_imports ii
      LEFT JOIN ingredients i ON ii.ingredient_id = i.id
      LEFT JOIN units u ON ii.unit_id = u.id
      WHERE ${filters.join(' AND ')}
      ORDER BY ${paging ? 'ii.created_at DESC, ii.id DESC' : 'ii.id'}`;

    const { sql, values: queryValues } = paging
      ? withPaging(baseQuery, values, paging)
      : { sql: baseQuery, values };

    const result = await db.query(sql, queryValues);

    if (paging) {
      const { total, rows } = stripTotal(result.rows);
      return res.json({ data: rows, total, page: paging.page, limit: paging.limit });
    }

    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getInventoryImportById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['ii.id = $1', 'ii.shop_id = $2'];
    const values = [id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`ii.branch_id = $${values.length}`);
    }

    const result = await db.query(
      `SELECT ii.*, i.name AS ingredient_name, u.symbol AS unit_symbol
       FROM inventory_imports ii
       LEFT JOIN ingredients i ON ii.ingredient_id = i.id
       LEFT JOIN units u ON ii.unit_id = u.id
       WHERE ${filters.join(' AND ')}`,
      values
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu nhập kho' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createInventoryImport = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { ingredient_id, quantity, unit_id, import_price } = req.body;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');

    const branch_id = await resolveBranchForWrite(req, client);

    // Verify ingredient belongs to this shop, and lock it against concurrent imports
    const ingredientCheck = await client.query(
      'SELECT id FROM ingredients WHERE id = $1 AND shop_id = $2 FOR UPDATE',
      [ingredient_id, shop_id]
    );
    if (ingredientCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Nguyên liệu không tồn tại hoặc không thuộc cửa hàng của bạn' });
    }

    const unitResult = await client.query('SELECT conversion_factor FROM units WHERE id = $1', [unit_id]);
    if (unitResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Đơn vị không tồn tại' });
    }
    const factor = Number(unitResult.rows[0].conversion_factor);
    const baseQuantity = Number(quantity) * factor;

    const result = await client.query(
      `INSERT INTO inventory_imports (ingredient_id, quantity, unit_id, import_price, shop_id, branch_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [ingredient_id, quantity, unit_id, import_price, shop_id, branch_id]
    );

    await client.query(
      'UPDATE ingredients SET stock_quantity = stock_quantity + $1 WHERE id = $2',
      [baseQuantity, ingredient_id]
    );

    await recalculateIngredientAvgPrice(client, ingredient_id);

    await client.query(
      `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id, branch_id)
       VALUES ($1, 'import', $2, 'Nhập kho', $3, $4)`,
      [ingredient_id, baseQuantity, shop_id, branch_id]
    );

    await client.query('COMMIT');
    res.status(201).json(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};

exports.updateInventoryImport = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { id } = req.params;
    const { quantity, unit_id, import_price } = req.body;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');

    const branch_id = await getEffectiveBranchId(req);
    const importFilters = ['id = $1', 'shop_id = $2'];
    const importValues = [id, shop_id];
    if (branch_id) {
      importValues.push(branch_id);
      importFilters.push(`branch_id = $${importValues.length}`);
    }
    const importResult = await client.query(
      `SELECT * FROM inventory_imports WHERE ${importFilters.join(' AND ')} FOR UPDATE`,
      importValues
    );
    if (importResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy phiếu nhập kho' });
    }
    const oldImport = importResult.rows[0];

    const unitsResult = await client.query(
      'SELECT id, conversion_factor FROM units WHERE id = $1 OR id = $2',
      [oldImport.unit_id, unit_id]
    );
    const unitMap = {};
    unitsResult.rows.forEach((u) => { unitMap[u.id] = Number(u.conversion_factor); });
    if (unitMap[unit_id] === undefined) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Đơn vị không tồn tại' });
    }

    const oldBaseQuantity = Number(oldImport.quantity) * unitMap[oldImport.unit_id];
    const newBaseQuantity = Number(quantity) * unitMap[unit_id];

    await client.query(
      'UPDATE ingredients SET stock_quantity = stock_quantity - $1 + $2 WHERE id = $3',
      [oldBaseQuantity, newBaseQuantity, oldImport.ingredient_id]
    );

    const result = await client.query(
      `UPDATE inventory_imports SET quantity = $1, unit_id = $2, import_price = $3
       WHERE id = $4 RETURNING *`,
      [quantity, unit_id, import_price, id]
    );

    await recalculateIngredientAvgPrice(client, oldImport.ingredient_id);

    await client.query('COMMIT');
    res.json(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};

exports.deleteInventoryImport = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');

    const branch_id = await getEffectiveBranchId(req);
    const importFilters = ['id = $1', 'shop_id = $2'];
    const importValues = [id, shop_id];
    if (branch_id) {
      importValues.push(branch_id);
      importFilters.push(`branch_id = $${importValues.length}`);
    }
    const importResult = await client.query(
      `SELECT * FROM inventory_imports WHERE ${importFilters.join(' AND ')} FOR UPDATE`,
      importValues
    );
    if (importResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy phiếu nhập kho' });
    }
    const importRow = importResult.rows[0];

    const unitResult = await client.query('SELECT conversion_factor FROM units WHERE id = $1', [importRow.unit_id]);
    const factor = Number(unitResult.rows[0].conversion_factor);
    const baseQuantity = Number(importRow.quantity) * factor;

    const ingredientResult = await client.query(
      'SELECT stock_quantity FROM ingredients WHERE id = $1 FOR UPDATE',
      [importRow.ingredient_id]
    );
    const currentStock = Number(ingredientResult.rows[0].stock_quantity);

    if (currentStock < baseQuantity) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Không thể xóa phiếu nhập vì tồn kho hiện tại không đủ' });
    }

    await client.query(
      'UPDATE ingredients SET stock_quantity = stock_quantity - $1 WHERE id = $2',
      [baseQuantity, importRow.ingredient_id]
    );

    await client.query('DELETE FROM inventory_imports WHERE id = $1', [id]);

    await recalculateIngredientAvgPrice(client, importRow.ingredient_id);

    await client.query(
      `INSERT INTO inventory_logs (ingredient_id, change_type, quantity, note, shop_id, branch_id)
       VALUES ($1, 'adjust', $2, $3, $4, $5)`,
      [importRow.ingredient_id, baseQuantity, `Xóa phiếu nhập kho #${id}`, shop_id, importRow.branch_id]
    );

    await client.query('COMMIT');
    res.json({ message: 'Inventory import deleted successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};
