const db = require('../config/db');
const { getEffectiveBranchId } = require('../utils/branchScope');
const { computeVariantStockStatus } = require('../utils/inventoryAllocation');

// Múi giờ nghiệp vụ của cửa hàng. Mọi việc "gom theo ngày" và "lọc theo khoảng
// ngày" đều phải quy về giờ địa phương này, nếu không đơn đặt lúc 0h-7h sáng sẽ
// bị tính sang ngày hôm trước (server chạy UTC).
const SHOP_TIMEZONE = process.env.SHOP_TIMEZONE || 'Asia/Ho_Chi_Minh';

// created_at là `timestamptz` hay `timestamp`? Hai kiểu cần hai cách quy đổi
// khác nhau, và đoán sai thì lệch đúng 7 tiếng theo chiều ngược lại. Hỏi thẳng
// information_schema một lần rồi nhớ kết quả cho cả vòng đời tiến trình.
let timestamptzProbe = null;
const createdAtIsTimestamptz = () => {
  if (!timestamptzProbe) {
    timestamptzProbe = db
      .query(
        `SELECT data_type FROM information_schema.columns
         WHERE table_name = 'orders' AND column_name = 'created_at' LIMIT 1`
      )
      .then((result) => result.rows[0]?.data_type === 'timestamp with time zone')
      .catch(() => false);
  }
  return timestamptzProbe;
};

// Biểu thức trả về "giờ treo tường" của cửa hàng cho một cột thời gian.
//
// - `timestamptz` (ví dụ orders.delivery_time): AT TIME ZONE quy đổi về giờ địa
//   phương, không phụ thuộc cấu hình session.
// - `timestamp` (ví dụ orders.created_at): đã kiểm chứng trên database đang chạy
//   rằng giá trị lưu sẵn LÀ giờ Việt Nam, nên giữ nguyên. Xem thêm phần giải
//   thích đầy đủ ở config/db.js và migrations/fix_timestamp_timezone.sql.
const localTime = (column, isTz) => (isTz ? `(${column} AT TIME ZONE '${SHOP_TIMEZONE}')` : column);

// "Bây giờ" theo giờ cửa hàng, dạng timestamp không múi giờ - so sánh trực tiếp
// được với các cột created_at. Viết tường minh thay vì dùng NOW() trần, để kết
// quả không đổi theo múi giờ mà session hay máy chủ đang đặt.
const NOW_LOCAL = `(NOW() AT TIME ZONE '${SHOP_TIMEZONE}')`;

// Gom tham số truy vấn vào một chỗ và tự phát số thứ tự $n.
//
// Trước đây mỗi hàm tự tính chỉ số placeholder bằng tay (`startIndex = 2`, ...),
// nên báo cáo "Khách hàng VIP" dùng $2 cho cả ngưỡng chi tiêu lẫn c.created_at
// và luôn vỡ khi có khoảng ngày. Với builder này, một giá trị vào -> đúng một
// placeholder ra, không còn chỗ cho lỗi lệch chỉ số.
const createParams = (initial = []) => {
  const values = [...initial];
  return {
    values,
    add(value) {
      values.push(value);
      return `$${values.length}`;
    },
  };
};

const parseQueryArray = (value) => {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null || value === '') return [];
  return [value];
};

const normalizeDate = (date, isEnd = false) => {
  if (!date) return null;
  if (date.length === 10) {
    return `${date} ${isEnd ? '23:59:59' : '00:00:00'}`;
  }
  return date;
};

// Lọc theo khoảng ngày, so sánh trên giờ địa phương của cửa hàng để khớp đúng
// cái ngày mà người dùng chọn trên lịch.
const dateClause = (params, column, { startDate, endDate }, isTz) => {
  const conditions = [];
  const expr = localTime(column, isTz);
  if (startDate) {
    conditions.push(`${expr} >= ${params.add(normalizeDate(startDate, false))}::timestamp`);
  }
  if (endDate) {
    conditions.push(`${expr} <= ${params.add(normalizeDate(endDate, true))}::timestamp`);
  }
  return conditions.length ? ` AND ${conditions.join(' AND ')}` : '';
};

const inClause = (params, column, options) => {
  if (!options || options.length === 0) return '';
  return ` AND lower(${column}) = ANY(${params.add(options.map((item) => String(item).toLowerCase()))}::text[])`;
};

// Giới hạn theo chi nhánh đang chọn trên thanh Header. Trả về chuỗi rỗng khi
// admin đang xem "Tất cả chi nhánh", và luôn có giá trị với tài khoản nhân viên
// (họ bị ghim cứng vào chi nhánh của mình từ JWT).
const branchClause = (params, column, branchId) => {
  if (!branchId) return '';
  return ` AND ${column} = ${params.add(branchId)}`;
};

// Doanh thu chỉ được tính trên đơn ĐÃ HOÀN THÀNH.
//
// Trước đây các truy vấn doanh thu cộng cả đơn đang chờ và đơn đã hủy, nên số
// trên Dashboard (vốn chỉ cộng 'completed') và số trong file Excel không bao giờ
// khớp nhau. Đơn chưa giao xong thì chưa phải tiền của cửa hàng.
const COMPLETED_ONLY = ` AND lower(o.status) = 'completed'`;

const getRevenueReport = async (shop_id, type, filters, ctx) => {
  const { branchId, isTz } = ctx;

  switch (type) {
    case 'overview': {
      const orderParams = createParams([shop_id]);
      const orderQuery = `
        SELECT
          COALESCE(SUM(o.total_price), 0)::numeric AS total_revenue,
          COUNT(*)::INT AS total_orders,
          COALESCE(AVG(o.total_price), 0)::numeric AS avg_order_value,
          COALESCE(SUM(o.total_cost), 0)::numeric AS cogs,
          COALESCE(SUM(o.profit), 0)::numeric AS gross_profit
        FROM orders o
        WHERE o.shop_id = $1${COMPLETED_ONLY}${branchClause(orderParams, 'o.branch_id', branchId)}${dateClause(orderParams, 'o.created_at', filters, isTz)}`;

      // Tổng khách và khách mới: "tổng" là toàn bộ khách của cửa hàng (không
      // giới hạn theo kỳ), "mới" mới là khách đăng ký trong kỳ đang xem.
      const custParams = createParams([shop_id]);
      const totalCustomerClause = `${branchClause(custParams, 'c.branch_id', branchId)}`;
      const newCustomerParams = createParams([shop_id]);
      const newCustomerClause = `${branchClause(newCustomerParams, 'c.branch_id', branchId)}${dateClause(newCustomerParams, 'c.created_at', filters, isTz)}`;

      const [orderResult, totalCustomers, newCustomers] = await Promise.all([
        db.query(orderQuery, orderParams.values),
        db.query(
          `SELECT COUNT(*)::INT AS total_customers FROM customers c WHERE c.shop_id = $1${totalCustomerClause}`,
          custParams.values
        ),
        db.query(
          `SELECT COUNT(*)::INT AS new_customers FROM customers c WHERE c.shop_id = $1${newCustomerClause}`,
          newCustomerParams.values
        ),
      ]);

      return [{
        total_revenue: orderResult.rows[0].total_revenue,
        total_orders: orderResult.rows[0].total_orders,
        avg_order_value: orderResult.rows[0].avg_order_value,
        total_customers: totalCustomers.rows[0].total_customers,
        new_customers: newCustomers.rows[0].new_customers,
        // Giá vốn và lợi nhuận lấy thẳng từ orders.total_cost / orders.profit -
        // những con số đã được "đóng băng" đúng lúc trừ kho khi đơn chuyển sang
        // giao hàng. Trước đây chỗ này lấy tổng tiền NHẬP KHO trong kỳ làm giá
        // vốn, mà nhập kho không phải giá vốn hàng đã bán.
        cogs: orderResult.rows[0].cogs,
        gross_profit: orderResult.rows[0].gross_profit,
      }];
    }

    case 'daily': {
      const params = createParams([shop_id]);
      const localExpr = localTime('o.created_at', isTz);
      const query = `
        SELECT
          TO_CHAR(date_trunc('day', ${localExpr}), 'YYYY-MM-DD') AS date,
          COUNT(*)::INT AS total_orders,
          COALESCE(SUM(o.total_price), 0)::numeric AS total_revenue,
          COALESCE(AVG(o.total_price), 0)::numeric AS avg_order_value,
          COALESCE(SUM(o.total_cost), 0)::numeric AS cogs,
          COALESCE(SUM(o.profit), 0)::numeric AS gross_profit
        FROM orders o
        WHERE o.shop_id = $1${COMPLETED_ONLY}${branchClause(params, 'o.branch_id', branchId)}${dateClause(params, 'o.created_at', filters, isTz)}
        GROUP BY date_trunc('day', ${localExpr})
        ORDER BY date`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'monthly': {
      const params = createParams([shop_id]);
      const localExpr = localTime('o.created_at', isTz);
      const query = `
        SELECT
          TO_CHAR(date_trunc('month', ${localExpr}), 'YYYY-MM') AS date,
          COUNT(*)::INT AS total_orders,
          COALESCE(SUM(o.total_price), 0)::numeric AS total_revenue,
          COALESCE(AVG(o.total_price), 0)::numeric AS avg_order_value,
          COALESCE(SUM(o.total_cost), 0)::numeric AS cogs,
          COALESCE(SUM(o.profit), 0)::numeric AS gross_profit
        FROM orders o
        WHERE o.shop_id = $1${COMPLETED_ONLY}${branchClause(params, 'o.branch_id', branchId)}${dateClause(params, 'o.created_at', filters, isTz)}
        GROUP BY date_trunc('month', ${localExpr})
        ORDER BY date`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'profit': {
      // Dùng đúng các cột đã chốt trên đơn thay vì nhân lại với p.cost_price
      // (giá vốn hiện tại của sản phẩm) - giá nhập thay đổi theo thời gian, nên
      // tính lại kiểu đó sẽ ra lợi nhuận sai cho các đơn cũ.
      const params = createParams([shop_id]);
      const query = `
        SELECT
          COALESCE(SUM(o.total_price), 0)::numeric AS total_revenue,
          COALESCE(SUM(o.total_cost), 0)::numeric AS cogs,
          COALESCE(SUM(o.total_expense), 0)::numeric AS material_cost,
          COALESCE(SUM(o.actual_shipping_fee), 0)::numeric AS shipping_cost,
          COALESCE(SUM(o.profit), 0)::numeric AS gross_profit
        FROM orders o
        WHERE o.shop_id = $1${COMPLETED_ONLY}${branchClause(params, 'o.branch_id', branchId)}${dateClause(params, 'o.created_at', filters, isTz)}`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'top_products': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          p.product_code,
          p.name AS product_name,
          c.name AS category,
          COALESCE(SUM(oi.quantity), 0)::INT AS quantity_sold,
          COALESCE(SUM(oi.quantity * oi.price), 0)::numeric AS revenue
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        JOIN products p ON oi.product_id = p.id
        LEFT JOIN categories c ON p.category_id = c.id
        WHERE o.shop_id = $1${COMPLETED_ONLY}${branchClause(params, 'o.branch_id', branchId)}${dateClause(params, 'o.created_at', filters, isTz)}
        GROUP BY p.id, c.name
        ORDER BY quantity_sold DESC
        LIMIT 50`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'top_customers': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          c.customer_code,
          c.name AS customer_name,
          c.phone,
          COUNT(o.id)::INT AS order_count,
          COALESCE(SUM(o.total_price), 0)::numeric AS total_spent
        FROM orders o
        JOIN customers c ON o.customer_id = c.id
        WHERE o.shop_id = $1${COMPLETED_ONLY}${branchClause(params, 'o.branch_id', branchId)}${dateClause(params, 'o.created_at', filters, isTz)}
        GROUP BY c.id
        ORDER BY total_spent DESC
        LIMIT 50`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'ingredient_cost': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          i.name AS ingredient_name,
          COALESCE(SUM(ii.quantity), 0)::numeric AS total_quantity,
          COALESCE(SUM(ii.quantity * ii.import_price), 0)::numeric AS total_cost
        FROM inventory_imports ii
        JOIN ingredients i ON ii.ingredient_id = i.id
        WHERE ii.shop_id = $1${branchClause(params, 'ii.branch_id', branchId)}${dateClause(params, 'ii.created_at', filters, isTz)}
        GROUP BY i.id
        ORDER BY total_cost DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    default:
      return [];
  }
};

const getOrdersReport = async (shop_id, type, filters, ctx) => {
  const { branchId, isTz } = ctx;
  const { filterStatus } = filters;

  // Báo cáo đơn hàng KHÔNG mặc định lọc 'completed' - ở đây người dùng tự chọn
  // trạng thái muốn xem (kể cả đơn hủy), khác với nhóm báo cáo doanh thu.
  const scope = (params, extra = '') =>
    `o.shop_id = $1${branchClause(params, 'o.branch_id', branchId)}${dateClause(params, 'o.created_at', filters, isTz)}${extra}`;

  switch (type) {
    case 'order_list': {
      const params = createParams([shop_id]);
      const where = scope(params);
      const status = inClause(params, 'o.status', parseQueryArray(filterStatus));
      const query = `
        SELECT
          o.order_code,
          COALESCE(c.name, 'Khách lẻ') AS customer,
          COALESCE(c.phone, '') AS phone,
          o.shipping_address,
          COALESCE(string_agg(p.name || ' x' || oi.quantity, ', '), '') AS order_products,
          o.total_price AS total_amount,
          o.status,
          o.created_at
        FROM orders o
        LEFT JOIN customers c ON o.customer_id = c.id
        LEFT JOIN order_items oi ON oi.order_id = o.id
        LEFT JOIN products p ON oi.product_id = p.id
        WHERE ${where}${status}
        GROUP BY o.id, c.name, c.phone
        ORDER BY o.created_at DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'status': {
      const params = createParams([shop_id]);
      const where = scope(params);
      const status = inClause(params, 'o.status', parseQueryArray(filterStatus));
      const query = `
        SELECT
          o.status,
          COUNT(*)::INT AS order_count,
          COALESCE(SUM(o.total_price), 0)::numeric AS total_revenue
        FROM orders o
        WHERE ${where}${status}
        GROUP BY o.status
        ORDER BY order_count DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'customer': {
      const params = createParams([shop_id]);
      const where = scope(params);
      const status = inClause(params, 'o.status', parseQueryArray(filterStatus));
      const query = `
        SELECT
          c.customer_code,
          c.name AS customer,
          c.phone,
          COUNT(o.id)::INT AS order_count,
          COALESCE(SUM(o.total_price), 0)::numeric AS total_spent
        FROM orders o
        JOIN customers c ON o.customer_id = c.id
        WHERE ${where}${status}
        GROUP BY c.id
        ORDER BY total_spent DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'product': {
      const params = createParams([shop_id]);
      const where = scope(params);
      const status = inClause(params, 'o.status', parseQueryArray(filterStatus));
      const query = `
        SELECT
          p.product_code,
          p.name AS product_name,
          COALESCE(SUM(oi.quantity), 0)::INT AS quantity_sold,
          COALESCE(SUM(oi.quantity * oi.price), 0)::numeric AS revenue
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        JOIN products p ON oi.product_id = p.id
        WHERE ${where}${status}
        GROUP BY p.id
        ORDER BY quantity_sold DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'canceled': {
      const params = createParams([shop_id]);
      // Báo cáo này tự chốt trạng thái là đơn hủy, bỏ qua bộ lọc trạng thái của
      // người dùng. Chấp nhận cả hai cách viết vì dữ liệu cũ có lẫn 'canceled'.
      const where = scope(params, ` AND lower(o.status) IN ('canceled', 'cancelled')`);
      const query = `
        SELECT
          o.order_code,
          COALESCE(c.name, 'Khách lẻ') AS customer,
          COALESCE(c.phone, '') AS phone,
          o.shipping_address,
          COALESCE(string_agg(p.name || ' x' || oi.quantity, ', '), '') AS order_products,
          o.total_price AS total_amount,
          o.status,
          o.created_at
        FROM orders o
        LEFT JOIN customers c ON o.customer_id = c.id
        LEFT JOIN order_items oi ON oi.order_id = o.id
        LEFT JOIN products p ON oi.product_id = p.id
        WHERE ${where}
        GROUP BY o.id, c.name, c.phone
        ORDER BY o.created_at DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    default:
      return [];
  }
};

const getProductsReport = async (shop_id, type, filters, ctx) => {
  const { branchId, isTz } = ctx;

  // Số bán được gộp sẵn trong một subquery rồi mới LEFT JOIN vào products.
  //
  // Bản cũ đặt điều kiện `o.created_at` ở WHERE trên một LEFT JOIN, khiến nó bị
  // "ép" thành INNER JOIN: mọi sản phẩm không bán được cái nào trong kỳ biến mất
  // khỏi báo cáo - đúng những món ế mà người ta cần nhìn thấy nhất. Gộp trước
  // rồi join vừa giữ được sản phẩm bán 0 cái (thành số 0), vừa tránh nhân chéo
  // products × orders nếu chuyển điều kiện lên mệnh đề ON.
  //
  // profit dùng oi.cost_price - giá vốn đã chốt lúc trừ kho, đã tính cho cả dòng
  // (không nhân thêm quantity) - thay vì p.cost_price là giá vốn ở thời điểm
  // hiện tại, vốn sẽ tính sai lợi nhuận của các đơn cũ khi giá nhập thay đổi.
  const buildBaseQuery = (params) => {
    const soldScope = `${branchClause(params, 'o.branch_id', branchId)}${dateClause(params, 'o.created_at', filters, isTz)}`;
    const productScope = branchClause(params, 'p.branch_id', branchId);
    return `
    SELECT
      p.product_code,
      p.name AS product_name,
      c.name AS category,
      p.price AS sale_price,
      p.cost_price,
      COALESCE(s.quantity_sold, 0)::INT AS quantity_sold,
      COALESCE(s.revenue, 0)::numeric AS revenue,
      COALESCE(s.profit, 0)::numeric AS profit
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN (
      SELECT
        oi.product_id,
        SUM(oi.quantity) AS quantity_sold,
        SUM(oi.quantity * oi.price) AS revenue,
        SUM(oi.quantity * oi.price) - SUM(COALESCE(oi.cost_price, 0)) AS profit
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      WHERE o.shop_id = $1${COMPLETED_ONLY}${soldScope}
      GROUP BY oi.product_id
    ) s ON s.product_id = p.id
    WHERE p.shop_id = $1${productScope}`;
  };

  const orderings = {
    product_list: 'ORDER BY p.id',
    stock: 'ORDER BY quantity_sold DESC',
    best_sellers: 'ORDER BY quantity_sold DESC LIMIT 50',
    revenue: 'ORDER BY revenue DESC LIMIT 50',
    profit: 'ORDER BY profit DESC LIMIT 50',
  };

  const ordering = orderings[type];
  if (!ordering) return [];

  const params = createParams([shop_id]);
  const result = await db.query(`${buildBaseQuery(params)} ${ordering}`, params.values);
  return result.rows;
};

const getCustomersReport = async (shop_id, type, filters, ctx) => {
  const { branchId, isTz } = ctx;
  const { vipThreshold } = filters;

  // Đơn của khách chỉ đếm/ cộng trong khoảng ngày đang xem, nhưng bản thân khách
  // hàng thì không bị lọc theo ngày tạo (trừ báo cáo "Khách hàng mới") - nếu lọc
  // cả hai thì danh sách khách sẽ mất sạch những khách cũ vẫn đang mua đều.
  const buildQuery = (params, { whereExtra = '', orderBy }) => {
    const orderJoin = `${dateClause(params, 'o.created_at', filters, isTz)}`;
    const custBranch = branchClause(params, 'c.branch_id', branchId);
    return `
      SELECT
        c.customer_code,
        c.name AS customer_name,
        c.phone,
        c.address,
        c.total_spent,
        COUNT(o.id)::INT AS order_count,
        c.created_at
      FROM customers c
      LEFT JOIN orders o
        ON o.customer_id = c.id AND o.shop_id = c.shop_id
        AND lower(o.status) = 'completed'${orderJoin}
      WHERE c.shop_id = $1${custBranch}${whereExtra}
      GROUP BY c.id
      ${orderBy}`;
  };

  switch (type) {
    case 'customer_list': {
      const params = createParams([shop_id]);
      const query = buildQuery(params, { orderBy: 'ORDER BY c.created_at DESC' });
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'vip': {
      // Ngưỡng chi tiêu có placeholder riêng do builder cấp phát, nên không còn
      // đụng độ với các tham số ngày như bản cũ (cả hai cùng dùng $2 -> lỗi).
      const params = createParams([shop_id]);
      const threshold = Number(vipThreshold) || 0;
      const whereExtra = ` AND c.total_spent >= ${params.add(threshold)}`;
      const query = buildQuery(params, { whereExtra, orderBy: 'ORDER BY c.total_spent DESC' });
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'new_customers': {
      // Chỉ riêng báo cáo này mới lọc theo ngày TẠO KHÁCH HÀNG.
      const params = createParams([shop_id]);
      const whereExtra = dateClause(params, 'c.created_at', filters, isTz);
      const query = buildQuery(params, { whereExtra, orderBy: 'ORDER BY c.created_at DESC' });
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'purchase_history': {
      const params = createParams([shop_id]);
      const query = buildQuery(params, { orderBy: 'ORDER BY order_count DESC, c.created_at DESC' });
      const result = await db.query(query, params.values);
      return result.rows;
    }

    default:
      return [];
  }
};

const getInventoryReport = async (shop_id, type, filters, ctx) => {
  const { branchId, isTz } = ctx;

  const incomingQuery = (params) => `
    SELECT
      i.name AS ingredient_name,
      'Nhập kho' AS transaction_type,
      ii.quantity,
      ii.import_price AS cost_price,
      '' AS note,
      ii.created_at AS transaction_date
    FROM inventory_imports ii
    JOIN ingredients i ON ii.ingredient_id = i.id
    WHERE ii.shop_id = $1${branchClause(params, 'ii.branch_id', branchId)}${dateClause(params, 'ii.created_at', filters, isTz)}`;

  const outgoingQuery = (params) => `
    SELECT
      i.name AS ingredient_name,
      COALESCE(il.change_type, 'Xuất kho') AS transaction_type,
      il.quantity,
      NULL::numeric AS cost_price,
      il.note,
      il.created_at AS transaction_date
    FROM inventory_logs il
    JOIN ingredients i ON il.ingredient_id = i.id
    WHERE il.shop_id = $1${branchClause(params, 'il.branch_id', branchId)}${dateClause(params, 'il.created_at', filters, isTz)}`;

  switch (type) {
    case 'incoming': {
      const params = createParams([shop_id]);
      const result = await db.query(`${incomingQuery(params)} ORDER BY ii.created_at DESC`, params.values);
      return result.rows;
    }

    case 'outgoing': {
      const params = createParams([shop_id]);
      const result = await db.query(`${outgoingQuery(params)} ORDER BY il.created_at DESC`, params.values);
      return result.rows;
    }

    case 'in_out_stock':
    case 'history': {
      // Một truy vấn UNION thay cho hai lượt đi-về rồi sort bằng JavaScript.
      const params = createParams([shop_id]);
      const query = `
        SELECT * FROM (
          ${incomingQuery(params)}
          UNION ALL
          ${outgoingQuery(params)}
        ) AS combined
        ORDER BY transaction_date DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    default:
      return [];
  }
};

const getIngredientsReport = async (shop_id, type, filters, ctx) => {
  const { branchId, isTz } = ctx;

  switch (type) {
    case 'ingredient_list':
    case 'stock': {
      // Tồn kho là số liệu tại thời điểm hiện tại, không phải số phát sinh trong
      // kỳ - nên không lọc theo khoảng ngày.
      const params = createParams([shop_id]);
      const query = `
        SELECT
          i.name AS ingredient_name,
          u.symbol AS unit,
          i.stock_quantity AS stock,
          COALESCE(i.avg_price, 0)::numeric AS avg_cost,
          COALESCE(i.stock_quantity * COALESCE(i.avg_price, 0), 0)::numeric AS stock_value
        FROM ingredients i
        LEFT JOIN units u ON i.unit_id = u.id
        WHERE i.shop_id = $1${branchClause(params, 'i.branch_id', branchId)}
        ORDER BY i.name`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'low_stock': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          i.name AS ingredient_name,
          u.symbol AS unit,
          i.stock_quantity AS stock,
          COALESCE(i.warning_threshold, 0) AS warning_threshold,
          COALESCE(i.avg_price, 0)::numeric AS avg_cost,
          COALESCE(i.stock_quantity * COALESCE(i.avg_price, 0), 0)::numeric AS stock_value
        FROM ingredients i
        LEFT JOIN units u ON i.unit_id = u.id
        WHERE i.shop_id = $1${branchClause(params, 'i.branch_id', branchId)}
          AND i.stock_quantity <= COALESCE(i.warning_threshold, 0)
        ORDER BY i.stock_quantity ASC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'incoming_history': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          i.name AS ingredient_name,
          u.symbol AS unit,
          ii.quantity AS stock,
          COALESCE(i.avg_price, 0)::numeric AS avg_cost,
          COALESCE(ii.quantity * COALESCE(i.avg_price, 0), 0)::numeric AS stock_value,
          ii.created_at AS transaction_date
        FROM inventory_imports ii
        JOIN ingredients i ON ii.ingredient_id = i.id
        LEFT JOIN units u ON i.unit_id = u.id
        WHERE ii.shop_id = $1${branchClause(params, 'ii.branch_id', branchId)}${dateClause(params, 'ii.created_at', filters, isTz)}
        ORDER BY ii.created_at DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'outgoing_history': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          i.name AS ingredient_name,
          u.symbol AS unit,
          il.quantity AS stock,
          COALESCE(i.avg_price, 0)::numeric AS avg_cost,
          COALESCE(il.quantity * COALESCE(i.avg_price, 0), 0)::numeric AS stock_value,
          il.created_at AS transaction_date
        FROM inventory_logs il
        JOIN ingredients i ON il.ingredient_id = i.id
        LEFT JOIN units u ON i.unit_id = u.id
        WHERE il.shop_id = $1${branchClause(params, 'il.branch_id', branchId)}${dateClause(params, 'il.created_at', filters, isTz)}
        ORDER BY il.created_at DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    default:
      return [];
  }
};

const getRecipesReport = async (shop_id, type, filters, ctx) => {
  const { branchId } = ctx;
  // Công thức không có branch_id riêng - nó gắn với sản phẩm, nên lọc qua products.
  switch (type) {
    case 'recipe_list': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          p.name AS product_name,
          pv.name AS variant_name,
          COALESCE(string_agg(DISTINCT i.name, ', '), '') AS ingredients
        FROM recipes r
        JOIN product_variants pv ON r.product_variant_id = pv.id
        JOIN products p ON pv.product_id = p.id
        LEFT JOIN recipe_ingredients ri ON ri.recipe_id = r.id
        LEFT JOIN ingredients i ON ri.ingredient_id = i.id
        WHERE p.shop_id = $1${branchClause(params, 'p.branch_id', branchId)}
        GROUP BY p.name, pv.name, pv.id
        ORDER BY p.name, pv.name`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'recipe_details':
    case 'ingredient_cost': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          p.name AS product_name,
          pv.name AS variant_name,
          i.name AS ingredients,
          ri.quantity,
          u.symbol AS unit,
          COALESCE(i.avg_price, 0)::numeric AS avg_cost,
          COALESCE(ri.quantity * COALESCE(i.avg_price, 0), 0)::numeric AS ingredient_cost
        FROM recipe_ingredients ri
        JOIN recipes r ON ri.recipe_id = r.id
        JOIN product_variants pv ON r.product_variant_id = pv.id
        JOIN products p ON pv.product_id = p.id
        LEFT JOIN ingredients i ON ri.ingredient_id = i.id
        LEFT JOIN units u ON ri.unit_id = u.id
        WHERE p.shop_id = $1${branchClause(params, 'p.branch_id', branchId)}
        ORDER BY p.name, pv.name, i.name`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    default:
      return [];
  }
};

// So sánh các chi nhánh với nhau.
//
// Khác mọi báo cáo còn lại ở một điểm quan trọng: nó CỐ Ý bỏ qua chi nhánh đang
// chọn trên Header. Mục đích của báo cáo này là đặt các chi nhánh cạnh nhau, nên
// lọc còn một chi nhánh thì chẳng còn gì để so.
const getBranchesReport = async (shop_id, type, filters, ctx) => {
  const { isTz } = ctx;

  switch (type) {
    case 'comparison': {
      const params = createParams([shop_id]);
      const orderDate = dateClause(params, 'o.created_at', filters, isTz);
      // LEFT JOIN để chi nhánh mới mở, chưa bán được đơn nào vẫn hiện trong bảng
      // với số 0 - thay vì lặng lẽ biến mất và khiến người xem tưởng không có.
      const query = `
        SELECT
          b.name AS branch_name,
          b.code AS branch_code,
          COUNT(o.id)::INT AS total_orders,
          COALESCE(SUM(o.total_price), 0)::numeric AS total_revenue,
          COALESCE(SUM(o.profit), 0)::numeric AS gross_profit,
          COALESCE(SUM(o.total_cost), 0)::numeric AS cogs,
          COALESCE(AVG(o.total_price), 0)::numeric AS avg_order_value
        FROM branches b
        LEFT JOIN orders o
          ON o.branch_id = b.id AND o.shop_id = b.shop_id
          AND lower(o.status) = 'completed'${orderDate}
        WHERE b.shop_id = $1
        GROUP BY b.id
        ORDER BY total_revenue DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'daily_by_branch': {
      const params = createParams([shop_id]);
      const localExpr = localTime('o.created_at', isTz);
      const query = `
        SELECT
          TO_CHAR(date_trunc('day', ${localExpr}), 'YYYY-MM-DD') AS date,
          b.name AS branch_name,
          COUNT(*)::INT AS total_orders,
          COALESCE(SUM(o.total_price), 0)::numeric AS total_revenue,
          COALESCE(SUM(o.profit), 0)::numeric AS gross_profit
        FROM orders o
        JOIN branches b ON o.branch_id = b.id
        WHERE o.shop_id = $1${COMPLETED_ONLY}${dateClause(params, 'o.created_at', filters, isTz)}
        GROUP BY date_trunc('day', ${localExpr}), b.id
        ORDER BY date, b.name`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'top_products_by_branch': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          b.name AS branch_name,
          p.name AS product_name,
          COALESCE(SUM(oi.quantity), 0)::INT AS quantity_sold,
          COALESCE(SUM(oi.quantity * oi.price), 0)::numeric AS revenue
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        JOIN products p ON oi.product_id = p.id
        JOIN branches b ON o.branch_id = b.id
        WHERE o.shop_id = $1${COMPLETED_ONLY}${dateClause(params, 'o.created_at', filters, isTz)}
        GROUP BY b.id, p.id
        ORDER BY b.name, quantity_sold DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    default:
      return [];
  }
};

// Phí ship và chi phí theo NGÀY cho TỪNG KHÁCH HÀNG.
//
// Vì sao tách riêng thành một nhóm báo cáo: dữ liệu thật cho thấy cửa hàng thu
// của khách 121.000đ tiền ship nhưng trả shipper 5.901.000đ - lỗ 5,78 triệu, gần
// bằng 2/3 tổng giá vốn. Con số đó trước đây nằm rải trong từng đơn nên không ai
// thấy. Gộp theo khách và theo ngày thì lộ ra ngay khách nào đang lỗ tiền ship.
//
// Chỉ tính đơn ĐÃ HOÀN THÀNH, giống mọi báo cáo tiền khác trong hệ thống.
const getCustomerCostReport = async (shop_id, type, filters, ctx) => {
  const { branchId, isTz } = ctx;

  // Các cột tiền dùng chung cho cả ba cách gộp.
  const moneyColumns = `
      COUNT(*)::INT                                        AS so_don,
      COALESCE(SUM(o.total_price), 0)::numeric              AS doanh_thu,
      COALESCE(SUM(o.shipping_fee), 0)::numeric             AS ship_thu,
      COALESCE(SUM(o.actual_shipping_fee), 0)::numeric      AS ship_tra,
      -- Số dương = thu bù đủ tiền ship; số âm = cửa hàng đang bù lỗ vận chuyển.
      (COALESCE(SUM(o.shipping_fee), 0) - COALESCE(SUM(o.actual_shipping_fee), 0))::numeric AS ship_chenh_lech,
      COALESCE(SUM(o.total_cost), 0)::numeric               AS gia_von,
      COALESCE(SUM(o.total_expense), 0)::numeric            AS vat_tu,
      COALESCE(SUM(o.profit), 0)::numeric                   AS loi_nhuan`;

  const buildScope = (params) =>
    `o.shop_id = $1${COMPLETED_ONLY}${branchClause(params, 'o.branch_id', branchId)}${dateClause(params, 'o.created_at', filters, isTz)}`;

  // Khách lẻ (customer_id NULL) vẫn phải hiện - đó là 30 đơn và gần 800k tiền
  // ship trong dữ liệu thật, bỏ qua thì tổng không khớp.
  const customerLabel = `COALESCE(c.name, 'Khách lẻ')`;

  switch (type) {
    case 'by_customer_day': {
      const params = createParams([shop_id]);
      const localExpr = localTime('o.created_at', isTz);
      const query = `
        SELECT
          TO_CHAR(date_trunc('day', ${localExpr}), 'YYYY-MM-DD') AS date,
          ${customerLabel} AS customer_name,
          COALESCE(c.phone, '') AS phone,
          ${moneyColumns}
        FROM orders o
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE ${buildScope(params)}
        GROUP BY date_trunc('day', ${localExpr}), c.id, c.name, c.phone
        ORDER BY date DESC, ship_tra DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'by_customer': {
      const params = createParams([shop_id]);
      const query = `
        SELECT
          ${customerLabel} AS customer_name,
          COALESCE(c.phone, '') AS phone,
          COALESCE(c.address, '') AS address,
          ${moneyColumns}
        FROM orders o
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE ${buildScope(params)}
        GROUP BY c.id, c.name, c.phone, c.address
        ORDER BY ship_tra DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    case 'by_day': {
      const params = createParams([shop_id]);
      const localExpr = localTime('o.created_at', isTz);
      const query = `
        SELECT
          TO_CHAR(date_trunc('day', ${localExpr}), 'YYYY-MM-DD') AS date,
          ${moneyColumns}
        FROM orders o
        WHERE ${buildScope(params)}
        GROUP BY date_trunc('day', ${localExpr})
        ORDER BY date DESC`;
      const result = await db.query(query, params.values);
      return result.rows;
    }

    default:
      return [];
  }
};

const REPORT_HANDLERS = {
  revenue: getRevenueReport,
  orders: getOrdersReport,
  products: getProductsReport,
  customers: getCustomersReport,
  inventory: getInventoryReport,
  ingredients: getIngredientsReport,
  recipes: getRecipesReport,
  branches: getBranchesReport,
  customer_cost: getCustomerCostReport,
};

exports.getReport = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const reportKey = req.params.reportKey || req.query.reportKey;
    const { type, startDate, endDate, filterStatus, vipThreshold } = req.query;

    const handler = REPORT_HANDLERS[reportKey];
    if (!handler) {
      return res.status(400).json({ error: 'Loại báo cáo không xác định' });
    }

    const filters = {
      startDate,
      endDate,
      filterStatus: parseQueryArray(filterStatus),
      vipThreshold,
    };

    // Mọi báo cáo đều phải tôn trọng chi nhánh đang chọn trên Header, giống các
    // trang khác. Trước đây phần báo cáo bỏ qua hoàn toàn, nên admin chọn một
    // chi nhánh mà file Excel vẫn ra số của cả hệ thống.
    const [branchId, isTz] = await Promise.all([
      getEffectiveBranchId(req),
      createdAtIsTimestamptz(),
    ]);

    // Báo cáo "branches" đặt các chi nhánh cạnh nhau để so sánh, nên nó bỏ qua
    // bộ lọc chi nhánh trên Header - lọc còn một chi nhánh thì hết cái để so.
    const effectiveBranchId = reportKey === 'branches' ? null : branchId;
    const rows = await handler(shop_id, type, filters, { branchId: effectiveBranchId, isTz });
    res.json(rows);
  } catch (error) {
    next(error);
  }
};

// Tổng kết một ngày kinh doanh: doanh thu, lợi nhuận thật, cơ cấu chi phí, số
// đơn, giờ cao điểm và món bán chạy - tất cả trong một lượt gọi để trang
// "Doanh thu hôm nay" không phải tự tải toàn bộ đơn về rồi tính bằng JavaScript.
exports.getDailySummary = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const [branchId, isTz] = await Promise.all([
      getEffectiveBranchId(req),
      createdAtIsTimestamptz(),
    ]);

    const date = req.query.date || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Ngày không hợp lệ, cần định dạng YYYY-MM-DD' });
    }

    const localExpr = localTime('o.created_at', isTz);

    // Một truy vấn gộp cho cả 3 mốc so sánh: ngày đang xem, hôm trước, và cùng
    // thứ tuần trước - để biết "hôm nay hơn/kém hôm qua bao nhiêu phần trăm".
    const summaryQuery = `
      WITH scoped AS (
        SELECT o.*, date_trunc('day', ${localExpr})::date AS local_day
        FROM orders o
        WHERE o.shop_id = $1${branchId ? ' AND o.branch_id = $3' : ''}
          AND lower(o.status) = 'completed'
      )
      SELECT
        label,
        COALESCE(SUM(total_price), 0)::numeric      AS doanh_thu,
        COALESCE(SUM(profit), 0)::numeric           AS loi_nhuan,
        COALESCE(SUM(total_cost), 0)::numeric       AS gia_von,
        COALESCE(SUM(total_expense), 0)::numeric    AS vat_tu,
        COALESCE(SUM(actual_shipping_fee), 0)::numeric AS phi_ship,
        COUNT(*)::INT                               AS so_don,
        COALESCE(AVG(total_price), 0)::numeric      AS trung_binh_don
      FROM (
        SELECT 'today' AS label, s.* FROM scoped s WHERE s.local_day = $2::date
        UNION ALL
        SELECT 'yesterday', s.* FROM scoped s WHERE s.local_day = $2::date - 1
        UNION ALL
        SELECT 'last_week', s.* FROM scoped s WHERE s.local_day = $2::date - 7
      ) AS buckets
      GROUP BY label`;

    const hourlyQuery = `
      SELECT
        EXTRACT(HOUR FROM ${localExpr})::INT AS hour,
        COALESCE(SUM(o.total_price), 0)::numeric AS revenue,
        COUNT(*)::INT AS orders
      FROM orders o
      WHERE o.shop_id = $1 AND lower(o.status) = 'completed'
        AND date_trunc('day', ${localExpr})::date = $2::date${branchId ? ' AND o.branch_id = $3' : ''}
      GROUP BY hour
      ORDER BY hour`;

    const topProductsQuery = `
      SELECT
        p.name AS product_name,
        COALESCE(SUM(oi.quantity), 0)::INT AS quantity_sold,
        COALESCE(SUM(oi.quantity * oi.price), 0)::numeric AS revenue
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      JOIN products p ON oi.product_id = p.id
      WHERE o.shop_id = $1 AND lower(o.status) = 'completed'
        AND date_trunc('day', ${localExpr})::date = $2::date${branchId ? ' AND o.branch_id = $3' : ''}
      GROUP BY p.id
      ORDER BY quantity_sold DESC
      LIMIT 5`;

    const lowStockQuery = `
      SELECT
        i.name AS ingredient_name,
        i.stock_quantity AS stock,
        COALESCE(i.warning_threshold, 0) AS warning_threshold,
        u.symbol AS unit
      FROM ingredients i
      LEFT JOIN units u ON i.unit_id = u.id
      WHERE i.shop_id = $1 AND i.stock_quantity <= COALESCE(i.warning_threshold, 0)
        ${branchId ? 'AND i.branch_id = $2' : ''}
      ORDER BY i.stock_quantity ASC
      LIMIT 10`;

    const values = branchId ? [shop_id, date, branchId] : [shop_id, date];
    const lowStockValues = branchId ? [shop_id, branchId] : [shop_id];

    const [summary, hourly, topProducts, lowStock] = await Promise.all([
      db.query(summaryQuery, values),
      db.query(hourlyQuery, values),
      db.query(topProductsQuery, values),
      db.query(lowStockQuery, lowStockValues),
    ]);

    const emptyBucket = {
      doanh_thu: 0, loi_nhuan: 0, gia_von: 0, vat_tu: 0,
      phi_ship: 0, so_don: 0, trung_binh_don: 0,
    };
    const byLabel = (label) => {
      const row = summary.rows.find((r) => r.label === label);
      if (!row) return { ...emptyBucket };
      const { label: _ignored, ...rest } = row;
      return rest;
    };

    // Không còn lọc theo vai trò ở đây: endpoint này đã khoá cho riêng chủ quán
    // ở tầng route (verifyAdminToken). Giữ lại đoạn lọc nửa vời sẽ khiến người
    // đọc sau tưởng nhân viên vào được - trong khi nó vẫn trả về doanh thu.
    res.json({
      date,
      branch_id: branchId,
      role: req.user?.role,
      today: byLabel('today'),
      yesterday: byLabel('yesterday'),
      last_week: byLabel('last_week'),
      hourly: hourly.rows,
      top_products: topProducts.rows,
      low_stock: lowStock.rows,
    });
  } catch (error) {
    next(error);
  }
};

// Toàn bộ số liệu trang chủ trong MỘT lượt gọi, tính sẵn ở database.
//
// Trước đây Dashboard tải về toàn bộ đơn hàng + sản phẩm + nguyên liệu + khách
// hàng rồi cộng bằng JavaScript ngay trong trình duyệt. Hôm nay 50 đơn thì mượt,
// 5.000 đơn thì treo tab - và mỗi lần vào trang là kéo về vài megabyte dữ liệu
// chỉ để hiển thị mấy con số tổng.
exports.getDashboardSummary = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const [branchId, isTz] = await Promise.all([
      getEffectiveBranchId(req),
      createdAtIsTimestamptz(),
    ]);

    const period = ['all', 'today', 'this_week', 'this_month'].includes(req.query.period)
      ? req.query.period
      : 'all';
    const search = String(req.query.q || '').trim();

    const localExpr = localTime('o.created_at', isTz);

    // Khoảng thời gian tính theo giờ cửa hàng. 'all' không kèm điều kiện nào.
    const periodClause = {
      all: '',
      today: ` AND date_trunc('day', ${localExpr}) = date_trunc('day', ${NOW_LOCAL})`,
      this_week: ` AND date_trunc('week', ${localExpr}) = date_trunc('week', ${NOW_LOCAL})`,
      this_month: ` AND date_trunc('month', ${localExpr}) = date_trunc('month', ${NOW_LOCAL})`,
    }[period];

    const orderParams = createParams([shop_id]);
    const orderScope = `o.shop_id = $1${branchClause(orderParams, 'o.branch_id', branchId)}${periodClause}`;

    // Một truy vấn cho cả 4 con số của đơn hàng, thay vì 4 lượt quét bảng.
    const orderStatsQuery = `
      SELECT
        COUNT(*)::INT AS total_orders,
        COUNT(*) FILTER (WHERE lower(o.status) = 'pending')::INT AS pending_orders,
        COALESCE(SUM(o.total_price) FILTER (WHERE lower(o.status) = 'completed'), 0)::numeric AS revenue,
        COALESCE(SUM(o.profit) FILTER (WHERE lower(o.status) = 'completed'), 0)::numeric AS profit
      FROM orders o
      WHERE ${orderScope}`;

    // Đếm sản phẩm / nguyên liệu / khách hàng. Đây là số liệu "tại thời điểm hiện
    // tại" nên không áp bộ lọc thời gian - trừ "khách mới" vốn tính theo 7 ngày.
    const countParams = createParams([shop_id]);
    const pBranch = branchClause(countParams, 'p.branch_id', branchId);
    const iBranch = branchClause(countParams, 'i.branch_id', branchId);
    const cBranch = branchClause(countParams, 'c.branch_id', branchId);
    const countsQuery = `
      SELECT
        (SELECT COUNT(*)::INT FROM products p WHERE p.shop_id = $1${pBranch}) AS total_products,
        (SELECT COUNT(*)::INT FROM ingredients i WHERE i.shop_id = $1${iBranch}) AS total_ingredients,
        (SELECT COUNT(*)::INT FROM ingredients i WHERE i.shop_id = $1${iBranch}
           AND i.stock_quantity <= COALESCE(i.warning_threshold, 0)) AS low_stock,
        (SELECT COUNT(*)::INT FROM customers c WHERE c.shop_id = $1${cBranch}) AS total_customers,
        (SELECT COUNT(*)::INT FROM customers c WHERE c.shop_id = $1${cBranch}
           AND c.created_at >= ${NOW_LOCAL} - INTERVAL '7 days') AS new_customers`;

    // Đơn gần đây - chỗ duy nhất ô tìm kiếm trên trang chủ còn tác dụng.
    const recentParams = createParams([shop_id]);
    const recentScope = `o.shop_id = $1${branchClause(recentParams, 'o.branch_id', branchId)}${periodClause}`;
    const searchClause = search
      ? ` AND (o.order_code ILIKE ${recentParams.add(`%${search}%`)} OR c.name ILIKE ${recentParams.add(`%${search}%`)})`
      : '';
    const recentOrdersQuery = `
      SELECT o.id, o.order_code, o.status, o.total_price, o.created_at,
             COALESCE(c.name, 'Khách vãng lai') AS customer_name
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE ${recentScope}${searchClause}
      ORDER BY o.created_at DESC
      LIMIT 5`;

    const bestParams = createParams([shop_id]);
    const bestScope = `o.shop_id = $1${COMPLETED_ONLY}${branchClause(bestParams, 'o.branch_id', branchId)}${periodClause}`;
    const bestSellersQuery = `
      SELECT p.name, p.image_url, COALESCE(SUM(oi.quantity), 0)::INT AS sold_count
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      JOIN products p ON oi.product_id = p.id
      WHERE ${bestScope}
      GROUP BY p.id
      ORDER BY sold_count DESC
      LIMIT 5`;

    // Chuỗi doanh thu 7 ngày: sinh đủ 7 ngày bằng generate_series rồi LEFT JOIN,
    // để ngày không bán được gì vẫn hiện thành cột 0 thay vì biến mất khỏi biểu đồ.
    const chartParams = createParams([shop_id]);
    const chartScope = `o.shop_id = $1${COMPLETED_ONLY}${branchClause(chartParams, 'o.branch_id', branchId)}`;
    const chartQuery = `
      WITH days AS (
        SELECT generate_series(
          date_trunc('day', ${NOW_LOCAL}) - INTERVAL '6 days',
          date_trunc('day', ${NOW_LOCAL}),
          INTERVAL '1 day'
        )::date AS day
      ),
      revenue AS (
        SELECT date_trunc('day', ${localExpr})::date AS day,
               COALESCE(SUM(o.total_price), 0)::numeric AS total
        FROM orders o
        WHERE ${chartScope}
          AND ${localExpr} >= date_trunc('day', ${NOW_LOCAL}) - INTERVAL '6 days'
        GROUP BY 1
      )
      SELECT TO_CHAR(d.day, 'YYYY-MM-DD') AS date, COALESCE(r.total, 0)::numeric AS revenue
      FROM days d LEFT JOIN revenue r ON r.day = d.day
      ORDER BY d.day`;

    // ----- Cảnh báo cần xử lý ngay -----
    //
    // Hai thứ khiến cửa hàng mất tiền mà không ai nhận ra ngay: đơn nằm chờ quá
    // lâu không ai bấm xác nhận (khách đợi, rồi huỷ), và nguyên liệu đã cạn
    // nhưng chưa ai đi nhập (đến lúc có đơn mới phát hiện, không làm được).
    //
    // Tính ngay trong lượt gọi này thay vì dựng một tiến trình chạy nền: máy chủ
    // ngủ khi không ai dùng nên cron không đáng tin, mà thời điểm cần biết cũng
    // chính là lúc người ta mở trang chủ.
    const STALE_PENDING_MINUTES = Number(process.env.STALE_PENDING_MINUTES || 30);
    const alertParams = createParams([shop_id]);
    const stalePendingQuery = `
      SELECT o.id, o.order_code, o.created_at, o.total_price,
             EXTRACT(EPOCH FROM (${NOW_LOCAL} - o.created_at)) / 60 AS waiting_minutes
      FROM orders o
      WHERE o.shop_id = $1 AND lower(o.status) = 'pending'
        AND o.created_at < ${NOW_LOCAL} - INTERVAL '${STALE_PENDING_MINUTES} minutes'
        ${branchClause(alertParams, 'o.branch_id', branchId)}
      ORDER BY o.created_at ASC
      LIMIT 20`;

    const lowStockParams = createParams([shop_id]);
    const lowStockQuery = `
      SELECT i.name AS ingredient_name, i.stock_quantity AS stock,
             COALESCE(i.warning_threshold, 0) AS warning_threshold, u.symbol AS unit
      FROM ingredients i
      LEFT JOIN units u ON i.unit_id = u.id
      WHERE i.shop_id = $1 AND i.stock_quantity <= COALESCE(i.warning_threshold, 0)
        ${branchClause(lowStockParams, 'i.branch_id', branchId)}
      ORDER BY i.stock_quantity ASC
      LIMIT 20`;

    const [orderStats, counts, recentOrders, bestSellers, chart, stalePending, lowStock] = await Promise.all([
      db.query(orderStatsQuery, orderParams.values),
      db.query(countsQuery, countParams.values),
      db.query(recentOrdersQuery, recentParams.values),
      db.query(bestSellersQuery, bestParams.values),
      db.query(chartQuery, chartParams.values),
      db.query(stalePendingQuery, alertParams.values),
      db.query(lowStockQuery, lowStockParams.values),
    ]);

    const isStaff = req.user?.role === 'staff';

    res.json({
      period,
      branch_id: branchId,
      orders: {
        total: orderStats.rows[0].total_orders,
        pending: orderStats.rows[0].pending_orders,
        revenue: isStaff ? undefined : orderStats.rows[0].revenue,
        profit: isStaff ? undefined : orderStats.rows[0].profit,
      },
      counts: counts.rows[0],
      recent_orders: recentOrders.rows,
      best_sellers: bestSellers.rows,
      revenue_chart: isStaff ? [] : chart.rows,
      alerts: {
        stale_pending_minutes: STALE_PENDING_MINUTES,
        stale_pending: stalePending.rows.map((row) => ({
          ...row,
          waiting_minutes: Math.round(Number(row.waiting_minutes)),
        })),
        low_stock: lowStock.rows,
      },
    });
  } catch (error) {
    next(error);
  }
};


// Soát chất lượng dữ liệu: những thứ làm SỐ LIỆU BỊ SAI mà không báo lỗi.
//
// Khác với cảnh báo vận hành (đơn chờ lâu, nguyên liệu sắp hết) - đó là việc cần
// làm. Ở đây là những chỗ hệ thống vẫn chạy trơn tru nhưng con số in ra không
// còn đúng, nên rất khó tự phát hiện.
exports.getDataHealth = async (req, res, next) => {
  try {
    const shop_id = req.user.shop_id;
    const [branchId, isTz] = await Promise.all([
      getEffectiveBranchId(req),
      createdAtIsTimestamptz(),
    ]);

    // 1) Biến thể đang bán mà chưa khai báo công thức.
    //    Bán món này: kho KHÔNG bị trừ, giá vốn ghi 0 -> lợi nhuận bị thổi lên.
    const missingRecipeParams = createParams([shop_id]);
    const missingRecipeQuery = `
      SELECT pv.id, p.name AS product_name, pv.name AS variant_name, pv.price,
             COALESCE(sold.qty, 0)::INT AS sold_30d
      FROM product_variants pv
      JOIN products p ON pv.product_id = p.id
      LEFT JOIN (
        SELECT oi.product_variant_id, SUM(oi.quantity) AS qty
        FROM order_items oi JOIN orders o ON oi.order_id = o.id
        WHERE o.shop_id = $1 AND lower(o.status) = 'completed'
          AND o.created_at >= ${NOW_LOCAL} - INTERVAL '30 days'
        GROUP BY oi.product_variant_id
      ) sold ON sold.product_variant_id = pv.id
      WHERE p.shop_id = $1
        AND p.is_active IS NOT FALSE
        AND NOT EXISTS (SELECT 1 FROM recipes r WHERE r.product_variant_id = pv.id)
        ${branchClause(missingRecipeParams, 'p.branch_id', branchId)}
      ORDER BY sold_30d DESC, p.name
      LIMIT 50`;

    // 2) Nguyên liệu đã nhập kho nhưng giá trung bình vẫn 0 -> mọi món dùng nó
    //    đều bị tính thiếu giá vốn.
    const zeroPriceParams = createParams([shop_id]);
    const zeroPriceQuery = `
      SELECT i.id, i.name, i.stock_quantity
      FROM ingredients i
      WHERE i.shop_id = $1 AND COALESCE(i.avg_price, 0) = 0
        AND EXISTS (SELECT 1 FROM inventory_imports ii WHERE ii.ingredient_id = i.id)
        ${branchClause(zeroPriceParams, 'i.branch_id', branchId)}
      ORDER BY i.name
      LIMIT 50`;

    // 3) Đơn đã hoàn thành nhưng chưa nhập phí giao hàng thực tế.
    //    profit coi NULL là 0 -> lợi nhuận cao hơn thực tế đúng bằng tiền ship.
    const shippingParams = createParams([shop_id]);
    const missingShippingQuery = `
      SELECT o.id, o.order_code, o.created_at, o.total_price, o.shipping_fee
      FROM orders o
      WHERE o.shop_id = $1 AND lower(o.status) = 'completed'
        AND o.actual_shipping_fee IS NULL
        AND COALESCE(o.shipping_fee, 0) > 0
        ${branchClause(shippingParams, 'o.branch_id', branchId)}
      ORDER BY o.created_at DESC
      LIMIT 50`;

    // 4) Đơn đã chốt mà giá vốn bằng 0 -> lợi nhuận của đơn đó không đáng tin.
    const zeroCostParams = createParams([shop_id]);
    const zeroCostQuery = `
      SELECT COUNT(*)::INT AS n, COALESCE(SUM(o.total_price), 0)::numeric AS doanh_thu
      FROM orders o
      WHERE o.shop_id = $1 AND lower(o.status) IN ('shipping', 'completed')
        AND COALESCE(o.total_cost, 0) = 0
        ${branchClause(zeroCostParams, 'o.branch_id', branchId)}`;

    const [missingRecipe, zeroPrice, missingShipping, zeroCost, stockStatus, variantNames] = await Promise.all([
      db.query(missingRecipeQuery, missingRecipeParams.values),
      db.query(zeroPriceQuery, zeroPriceParams.values),
      db.query(missingShippingQuery, shippingParams.values),
      db.query(zeroCostQuery, zeroCostParams.values),
      computeVariantStockStatus(db, shop_id),
      db.query(
        `SELECT pv.id, p.name AS product_name, pv.name AS variant_name
         FROM product_variants pv JOIN products p ON p.id = pv.product_id
         WHERE p.shop_id = $1`,
        [shop_id]
      ),
    ]);

    // 5) Đơn vị trong công thức không quy đổi được sang đơn vị của nguyên liệu.
    //
    // Lỗi này chặn hẳn việc bán món: hệ thống không tính nổi cần bao nhiêu nên coi
    // như không đủ nguyên liệu, dù trong kho còn đầy. Trước đây hoàn toàn vô hình -
    // người bán chỉ thấy món báo "hết nguyên liệu" mà không hiểu vì sao.
    const nameById = {};
    for (const row of variantNames.rows) {
      nameById[row.id] = [row.product_name, row.variant_name].filter(Boolean).join(' / ');
    }
    const unitIssues = new Map();
    for (const [variantId, info] of Object.entries(stockStatus)) {
      for (const shortage of info.shortages || []) {
        if (shortage.needed !== null) continue;
        if (!unitIssues.has(shortage.ingredient_name)) {
          unitIssues.set(shortage.ingredient_name, { ingredient_name: shortage.ingredient_name, blocked_variants: [] });
        }
        const entry = unitIssues.get(shortage.ingredient_name);
        if (nameById[variantId]) entry.blocked_variants.push(nameById[variantId]);
      }
    }
    const unitMismatch = [...unitIssues.values()]
      .map((e) => ({ ...e, blocked_count: e.blocked_variants.length, blocked_variants: e.blocked_variants.slice(0, 10) }))
      .sort((a, b) => b.blocked_count - a.blocked_count);

    res.json({
      missing_recipe: missingRecipe.rows,
      zero_avg_price: zeroPrice.rows,
      missing_shipping_fee: missingShipping.rows,
      unit_mismatch: unitMismatch,
      zero_cost_orders: zeroCost.rows[0],
      // Tổng số việc cần xử lý, để giao diện hiện một con số duy nhất.
      total_issues:
        missingRecipe.rows.length + zeroPrice.rows.length + missingShipping.rows.length + unitMismatch.length,
    });
  } catch (error) {
    next(error);
  }
};
