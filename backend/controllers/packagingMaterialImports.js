const db = require('../config/db');

// Builds a map of all units and a helper to resolve each unit's cumulative
// conversion factor down to its root base unit (units can chain, e.g.
// "thùng" -> "hộp" -> base), mirroring the logic used when an import is created.
const buildUnitFactorResolver = async (client) => {
  const unitRows = await client.query('SELECT id, base_unit_id, conversion_factor, type FROM units');
  const unitMap = {};
  unitRows.rows.forEach((u) => {
    unitMap[u.id] = u;
  });

  const getFactorToBase = (unitId) => {
    const unit = unitMap[unitId];
    if (!unit) return null;
    if (!unit.base_unit_id) return 1;
    const parentFactor = getFactorToBase(unit.base_unit_id);
    if (parentFactor === null) return null;
    return unit.conversion_factor * parentFactor;
  };

  return { unitMap, getFactorToBase };
};

// avg_price is the weighted-average PURCHASE price across the material's full
// packaging_material_imports history, recomputed from scratch every time an
// import is created/deleted so it's always correct and idempotent (same
// convention as recalculateIngredientAvgPrice in inventoryImports.js).
const recalculatePackagingMaterialAvgPrice = async (client, packagingMaterialId, materialUnitId) => {
  const { getFactorToBase } = await buildUnitFactorResolver(client);
  const importsResult = await client.query(
    'SELECT quantity, unit_id, import_price FROM packaging_material_imports WHERE packaging_material_id = $1',
    [packagingMaterialId]
  );

  const toBaseFactor = getFactorToBase(materialUnitId);
  let totalQuantity = 0;
  let totalValue = 0;
  importsResult.rows.forEach((row) => {
    const fromBaseFactor = getFactorToBase(row.unit_id);
    if (fromBaseFactor === null || toBaseFactor === null) return;
    const convertedQuantity = (Number(row.quantity) * fromBaseFactor) / toBaseFactor;
    totalQuantity += convertedQuantity;
    totalValue += convertedQuantity * Number(row.import_price);
  });

  const avgPrice = totalQuantity === 0 ? 0 : totalValue / totalQuantity;
  await client.query('UPDATE packaging_materials SET avg_price = $1 WHERE id = $2', [avgPrice, packagingMaterialId]);
  return avgPrice;
};

exports.getAllPackagingMaterialImports = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const result = await db.query(
      `SELECT pmi.*, pm.name AS packaging_material_name, u.symbol AS unit_symbol
       FROM packaging_material_imports pmi
       LEFT JOIN packaging_materials pm ON pmi.packaging_material_id = pm.id
       LEFT JOIN units u ON pmi.unit_id = u.id
       WHERE pmi.shop_id = $1
       ORDER BY pmi.id`,
      [shop_id]
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.getPackagingMaterialImportById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const result = await db.query(
      `SELECT pmi.*, pm.name AS packaging_material_name, u.symbol AS unit_symbol
       FROM packaging_material_imports pmi
       LEFT JOIN packaging_materials pm ON pmi.packaging_material_id = pm.id
       LEFT JOIN units u ON pmi.unit_id = u.id
       WHERE pmi.id = $1 AND pmi.shop_id = $2`,
      [id, shop_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu nhập vật tư' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createPackagingMaterialImport = async (req, res, next) => {
  try {
    const { packaging_material_id, quantity, unit_id, import_price } = req.body;
    const shop_id = req.user.shop_id;

    // Verify packaging material belongs to this shop
    const materialCheck = await db.query('SELECT id FROM packaging_materials WHERE id = $1 AND shop_id = $2', [packaging_material_id, shop_id]);
    if (materialCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Vật tư đóng gói không tồn tại hoặc không thuộc cửa hàng của bạn' });
    }

    const result = await db.query(
      `INSERT INTO packaging_material_imports (packaging_material_id, quantity, unit_id, import_price, shop_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [packaging_material_id, quantity, unit_id, import_price, shop_id]
    );

    // Convert imported quantity to the material's stored unit before updating stock quantity
    const materialResult = await db.query('SELECT unit_id, stock_quantity, avg_price FROM packaging_materials WHERE id = $1 AND shop_id = $2', [packaging_material_id, shop_id]);
    const materialRow = materialResult.rows[0];
    const materialUnitId = materialRow.unit_id;
    const oldStock = Number(materialRow.stock_quantity) || 0;
    const oldAvgPrice = Number(materialRow.avg_price) || 0;

    const unitRows = await db.query('SELECT id, base_unit_id, conversion_factor, type FROM units');
    const unitMap = {};
    unitRows.rows.forEach(u => {
      unitMap[u.id] = u;
    });

    const getFactorToBase = (unitId) => {
      const unit = unitMap[unitId];
      if (!unit) return null;
      if (!unit.base_unit_id) return 1;
      const parentFactor = getFactorToBase(unit.base_unit_id);
      if (parentFactor === null) return null;
      return unit.conversion_factor * parentFactor;
    };

    const fromUnit = unitMap[unit_id];
    const toUnit = unitMap[materialUnitId];
    if (!fromUnit || !toUnit || fromUnit.type !== toUnit.type) {
      return res.status(400).json({ error: 'Đơn vị nhập kho và đơn vị của vật tư không cùng loại' });
    }

    const fromFactor = getFactorToBase(fromUnit.id);
    const toFactor = getFactorToBase(toUnit.id);
    if (fromFactor === null || toFactor === null) {
      return res.status(400).json({ error: 'Không thể quy đổi đơn vị' });
    }

    const convertedQuantity = (quantity * fromFactor) / toFactor;
    const newStock = oldStock + convertedQuantity;
    // Weighted-average cost: blend the existing stock value with the newly imported value
    const newAvgPrice = newStock === 0
      ? 0
      : ((oldStock * oldAvgPrice) + (convertedQuantity * import_price)) / newStock;

    await db.query(
      'UPDATE packaging_materials SET stock_quantity = $1, avg_price = $2 WHERE id = $3 AND shop_id = $4',
      [newStock, newAvgPrice, packaging_material_id, shop_id]
    );

    await db.query(
      `INSERT INTO packaging_material_logs (packaging_material_id, change_type, quantity, note, shop_id)
       VALUES ($1, 'import', $2, $3, $4)`,
      [packaging_material_id, convertedQuantity, 'Nhập kho', shop_id]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updatePackagingMaterialImport = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { packaging_material_id, quantity, unit_id, import_price } = req.body;
    const shop_id = req.user.shop_id;

    const result = await db.query(
      `UPDATE packaging_material_imports
       SET packaging_material_id = $1, quantity = $2, unit_id = $3, import_price = $4
       WHERE id = $5 AND shop_id = $6 RETURNING *`,
      [packaging_material_id, quantity, unit_id, import_price, id, shop_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu nhập vật tư' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deletePackagingMaterialImport = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');

    const importResult = await client.query(
      'SELECT * FROM packaging_material_imports WHERE id = $1 AND shop_id = $2 FOR UPDATE',
      [id, shop_id]
    );
    if (importResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy phiếu nhập vật tư' });
    }
    const importRow = importResult.rows[0];

    const materialResult = await client.query(
      'SELECT unit_id, stock_quantity FROM packaging_materials WHERE id = $1 AND shop_id = $2 FOR UPDATE',
      [importRow.packaging_material_id, shop_id]
    );
    if (materialResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy vật tư đóng gói' });
    }
    const material = materialResult.rows[0];

    const { getFactorToBase } = await buildUnitFactorResolver(client);
    const fromFactor = getFactorToBase(importRow.unit_id);
    const toFactor = getFactorToBase(material.unit_id);
    if (fromFactor === null || toFactor === null) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Không thể quy đổi đơn vị' });
    }
    const convertedQuantity = (Number(importRow.quantity) * fromFactor) / toFactor;

    if (Number(material.stock_quantity) < convertedQuantity) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Không thể xóa phiếu nhập vì tồn kho hiện tại không đủ' });
    }

    await client.query(
      'UPDATE packaging_materials SET stock_quantity = stock_quantity - $1 WHERE id = $2 AND shop_id = $3',
      [convertedQuantity, importRow.packaging_material_id, shop_id]
    );

    await client.query('DELETE FROM packaging_material_imports WHERE id = $1', [id]);

    await recalculatePackagingMaterialAvgPrice(client, importRow.packaging_material_id, material.unit_id);

    await client.query(
      `INSERT INTO packaging_material_logs (packaging_material_id, change_type, quantity, note, shop_id)
       VALUES ($1, 'adjust', $2, $3, $4)`,
      [importRow.packaging_material_id, convertedQuantity, `Xóa phiếu nhập kho vật tư #${id}`, shop_id]
    );

    await client.query('COMMIT');
    res.json({ message: 'Đã xóa phiếu nhập và hoàn lại kho vật tư' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};
