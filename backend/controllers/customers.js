const db = require('../config/db');
const { getEffectiveBranchId, resolveBranchForWrite } = require('../utils/branchScope');
const { wantsPaging, parsePaging, withPaging, stripTotal } = require('../utils/pagination');

exports.getAllCustomers = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['c.shop_id = $1'];
    const values = [shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`c.branch_id = $${values.length}`);
    }

    // Tìm theo tên hoặc số điện thoại, làm ở server để không phải tải toàn bộ
    // danh sách khách về trình duyệt chỉ để lọc bằng JavaScript.
    const search = String(req.query.q || '').trim();
    if (search) {
      values.push(`%${search}%`);
      filters.push(`(c.name ILIKE $${values.length} OR c.phone ILIKE $${values.length} OR c.customer_code ILIKE $${values.length})`);
    }

    const paging = wantsPaging(req) ? parsePaging(req) : null;
    const baseQuery = `
      SELECT c.*, u.name AS user_name, u.email AS user_email${paging ? ', COUNT(*) OVER()::INT AS total_count' : ''}
      FROM customers c
      LEFT JOIN users u ON c.user_id = u.id
      WHERE ${filters.join(' AND ')}
      ORDER BY c.id`;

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

exports.getCustomerById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['c.id = $1', 'c.shop_id = $2'];
    const values = [id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`c.branch_id = $${values.length}`);
    }

    const result = await db.query(
      `SELECT c.*, u.name AS user_name, u.email AS user_email
       FROM customers c
       LEFT JOIN users u ON c.user_id = u.id
       WHERE ${filters.join(' AND ')}`,
      values
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy khách hàng' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.createCustomer = async (req, res, next) => {
  try {
    const { user_id, name, phone, address, total_spent } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await resolveBranchForWrite(req);

    // Generate customer_code
    const codeQuery = `SELECT COALESCE(MAX(CAST(SUBSTRING(customer_code FROM 3) AS INTEGER)), 0) + 1 AS next_number
                       FROM customers WHERE shop_id = $1 AND customer_code LIKE 'KH%'`;
    const codeResult = await db.query(codeQuery, [shop_id]);
    const nextNumber = codeResult.rows[0].next_number;
    const customer_code = 'KH' + nextNumber.toString();

    const result = await db.query(
      'INSERT INTO customers (user_id, name, phone, address, total_spent, shop_id, customer_code, branch_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
      [user_id || null, name, phone, address, total_spent || 0, shop_id, customer_code, branch_id]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.updateCustomer = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { user_id, name, phone, address, total_spent, customer_code } = req.body;
    const shop_id = req.user.shop_id;
    const branch_id = await getEffectiveBranchId(req);

    const filters = ['id = $7', 'shop_id = $8'];
    const values = [user_id || null, name, phone, address, total_spent, customer_code, id, shop_id];
    if (branch_id) {
      values.push(branch_id);
      filters.push(`branch_id = $${values.length}`);
    }

    const result = await db.query(
      `UPDATE customers SET user_id = $1, name = $2, phone = $3, address = $4, total_spent = $5, customer_code = $6
       WHERE ${filters.join(' AND ')} RETURNING *`,
      values
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy khách hàng' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
};

exports.deleteCustomer = async (req, res, next) => {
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

    const result = await db.query(`DELETE FROM customers WHERE ${filters.join(' AND ')} RETURNING id`, values);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy khách hàng' });
    }
    res.json({ message: 'Customer deleted successfully' });
  } catch (error) {
    next(error);
  }
};
