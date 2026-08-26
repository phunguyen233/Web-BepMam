const db = require('../config/db');
const { copyBranchData } = require('../utils/branchCopy');

// Tables that carry branch_id with ON DELETE CASCADE - used to guard hard-delete
// so an admin can't accidentally wipe a branch's business data by deleting it.
const DEPENDENT_TABLES = [
  'customers', 'categories', 'products', 'promotions', 'orders', 'ingredients',
  'packaging_materials', 'inventory_imports', 'inventory_exports', 'inventory_logs',
  'packaging_batches', 'packaging_logs', 'ingredient_packaging_batches', 'ingredient_packaging_logs',
];

exports.getAllBranches = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const result = await db.query(
      'SELECT * FROM branches WHERE shop_id = $1 ORDER BY is_default DESC, name',
      [shop_id]
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
};

exports.createBranch = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { code, name, phone, email, address, copy_options } = req.body;
    const shop_id = req.user.shop_id;

    if (!code || !code.trim()) {
      return res.status(400).json({ error: 'Mã chi nhánh là bắt buộc' });
    }
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Tên chi nhánh là bắt buộc' });
    }

    const options = {
      categories: !!copy_options?.includes('categories'),
      ingredients: !!copy_options?.includes('ingredients'),
      packaging_materials: !!copy_options?.includes('packaging_materials'),
      products: !!copy_options?.includes('products'),
    };
    const shouldCopy = Object.values(options).some(Boolean);

    await client.query('BEGIN');

    const branchResult = await client.query(
      `INSERT INTO branches (shop_id, code, name, phone, email, address, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE) RETURNING *`,
      [shop_id, code.trim(), name.trim(), phone || null, email || null, address || null]
    );
    const branch = branchResult.rows[0];

    let copySummary = null;
    if (shouldCopy) {
      const defaultBranchResult = await client.query(
        'SELECT id FROM branches WHERE shop_id = $1 AND is_default = TRUE',
        [shop_id]
      );
      if (defaultBranchResult.rows.length > 0) {
        const sourceBranchId = defaultBranchResult.rows[0].id;
        // A brand-new branch is always its own source's opposite - never copy a branch onto itself.
        if (sourceBranchId !== branch.id) {
          copySummary = await copyBranchData(client, {
            shopId: shop_id,
            sourceBranchId,
            targetBranchId: branch.id,
            options,
          });
        }
      }
    }

    await client.query('COMMIT');
    res.status(201).json({ ...branch, copy_summary: copySummary });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Mã hoặc tên chi nhánh đã tồn tại' });
    }
    next(error);
  } finally {
    client.release();
  }
};

exports.updateBranch = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { code, name, phone, email, address, is_active } = req.body;
    const shop_id = req.user.shop_id;

    const result = await db.query(
      `UPDATE branches SET
         code = COALESCE($1, code),
         name = COALESCE($2, name),
         phone = $3,
         email = $4,
         address = $5,
         is_active = COALESCE($6, is_active)
       WHERE id = $7 AND shop_id = $8 RETURNING *`,
      [code?.trim(), name?.trim(), phone || null, email || null, address || null, is_active, id, shop_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy chi nhánh' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Mã hoặc tên chi nhánh đã tồn tại' });
    }
    next(error);
  }
};

exports.setDefaultBranch = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    await client.query('BEGIN');

    const branchCheck = await client.query('SELECT id FROM branches WHERE id = $1 AND shop_id = $2', [id, shop_id]);
    if (branchCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Không tìm thấy chi nhánh' });
    }

    await client.query('UPDATE branches SET is_default = FALSE WHERE shop_id = $1', [shop_id]);
    const result = await client.query('UPDATE branches SET is_default = TRUE WHERE id = $1 RETURNING *', [id]);

    await client.query('COMMIT');
    res.json(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};

exports.deleteBranch = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;

    const branchResult = await db.query('SELECT * FROM branches WHERE id = $1 AND shop_id = $2', [id, shop_id]);
    if (branchResult.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy chi nhánh' });
    }
    const branch = branchResult.rows[0];

    if (branch.is_default) {
      return res.status(400).json({ error: 'Không thể xóa chi nhánh mặc định. Hãy đặt chi nhánh khác làm mặc định trước.' });
    }

    // branch_id columns are ON DELETE CASCADE - refuse to delete a branch that
    // still has any business data, so staff can't accidentally wipe it via the UI.
    // "Vô hiệu hoá" (is_active = false) is the safe alternative for a retired branch.
    for (const table of DEPENDENT_TABLES) {
      const countResult = await db.query(`SELECT 1 FROM ${table} WHERE branch_id = $1 LIMIT 1`, [id]);
      if (countResult.rows.length > 0) {
        return res.status(400).json({
          error: `Chi nhánh vẫn còn dữ liệu (${table}), không thể xóa. Hãy vô hiệu hoá chi nhánh thay vì xóa.`,
        });
      }
    }

    const staffResult = await db.query('SELECT 1 FROM users WHERE branch_id = $1 LIMIT 1', [id]);
    if (staffResult.rows.length > 0) {
      return res.status(400).json({ error: 'Chi nhánh vẫn còn nhân viên được gán, không thể xóa.' });
    }

    await db.query('DELETE FROM branches WHERE id = $1', [id]);
    res.json({ message: 'Đã xóa chi nhánh' });
  } catch (error) {
    next(error);
  }
};
