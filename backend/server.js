const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const http = require('http');
const { initSocket } = require('./utils/socket');

dotenv.config();

const {
  verifyAdminToken,
  verifyToken,
  verifyApiKey,
  verifyTokenOrApiKey,
  verifyStaffToken,
  verifyStaffNoDelete,
  verifyStaffReadOnly,
  restrictWritesToStaff,
} = require('./middleware/authMiddleware');

const shopsRoutes = require('./routes/shops');
const shopsController = require('./controllers/shops');
const usersRoutes = require('./routes/users');
const customersRoutes = require('./routes/customers');
const unitsRoutes = require('./routes/units');
const categoriesRoutes = require('./routes/categories');
const productsRoutes = require('./routes/products');
const productVariantsRoutes = require('./routes/productVariants');
const ordersRoutes = require('./routes/orders');
const orderItemsRoutes = require('./routes/orderItems');
const ingredientsRoutes = require('./routes/ingredients');
const packagingMaterialsRoutes = require('./routes/packagingMaterials');
const recipesRoutes = require('./routes/recipes');
const recipeIngredientsRoutes = require('./routes/recipeIngredients');
const inventoryImportsRoutes = require('./routes/inventoryImports');
const inventoryLogsRoutes = require('./routes/inventoryLogs');
const packagingBatchesRoutes = require('./routes/packagingBatches');
const ingredientPackagingBatchesRoutes = require('./routes/ingredientPackagingBatches');
const packagingMaterialImportsRoutes = require('./routes/packagingMaterialImports');
const packagingMaterialLogsRoutes = require('./routes/packagingMaterialLogs');
const promotionsRoutes = require('./routes/promotions');
const inventoryExportsRoutes = require('./routes/inventoryExports');
const productPackagingMaterialsRoutes = require('./routes/productPackagingMaterials');
const reportsRoutes = require('./routes/reports');
const activityLogsRoutes = require('./routes/activityLogs');
const pushRoutes = require('./routes/push');
const paymentRoutes = require('./routes/payment');
const adminRoutes = require('./routes/admin');
const branchesRoutes = require('./routes/branches');

const app = express();
app.use(cors());
app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => {
    req.rawBody = buf.toString('utf8');
  },
}));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

app.get('/', (req, res) => {
  res.json({ message: 'Bếp Măm backend is running', status: 'ok' });
});

// Public routes (accessible with x-api-key header)
// Only this one lookup is meant to be public - the full shops router (create/update/delete)
// must stay behind verifyAdminToken below, it must never be mounted unauthenticated.
app.get('/api/shops/api-key/:apiKey', shopsController.getShopByApiKey);
app.use('/api/payment', paymentRoutes); // SePay payment endpoints

// Routes accessible with either admin token or x-api-key (for shop-frontend)
// Storefront phải ĐỌC được danh mục hàng hoá, nhưng chỉ người trong cửa hàng mới
// được SỬA. Trước đây thiếu lớp restrictWritesToStaff, nên bất kỳ tài khoản khách
// hàng nào cũng gọi được POST/PUT/DELETE lên sản phẩm và danh mục.
app.use('/api/products', verifyTokenOrApiKey, restrictWritesToStaff, productsRoutes);
app.use('/api/product-variants', verifyTokenOrApiKey, restrictWritesToStaff, productVariantsRoutes);
app.use('/api/categories', verifyTokenOrApiKey, restrictWritesToStaff, categoriesRoutes);
app.use('/api/units', verifyTokenOrApiKey, restrictWritesToStaff, unitsRoutes);
app.use('/api/customers', verifyTokenOrApiKey, customersRoutes);
app.use('/api/orders', verifyTokenOrApiKey, ordersRoutes);

// Protected routes (need admin token)
app.use('/api/shops/admin', verifyAdminToken, shopsRoutes);
app.use('/api/admin', verifyAdminToken, adminRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/activity-logs', activityLogsRoutes);
app.use('/api/push', pushRoutes);
// ---------------------------------------------------------------------
// KHU VỰC NGHIỆP VỤ KHO - nhân viên phải dùng được để vận hành quán.
//
// Trước đây tất cả những route này đều gán verifyAdminToken, nên tài khoản nhân
// viên nhận 403 ở mọi trang Nguyên liệu / Công thức / Nhập kho / Xuất kho /
// Khuyến mại - dù thanh menu vẫn hiện đầy đủ các mục đó. Nhân viên bấm vào chỉ
// thấy báo lỗi và không có cách nào làm việc.
//
// Ba mức quyền, chọn theo HỆ QUẢ của thao tác chứ không theo tên bảng:
//   verifyStaffToken     - nhân viên làm mọi thao tác (việc vận hành hằng ngày)
//   verifyStaffNoDelete  - nhân viên xem/thêm/sửa, không được xóa
//   verifyStaffReadOnly  - nhân viên chỉ xem
// ---------------------------------------------------------------------

// Việc vận hành hằng ngày: nhập kho, xuất kho, đóng gói, xử lý đơn.
app.use('/api/inventory-imports', verifyStaffToken, inventoryImportsRoutes);
app.use('/api/inventory-exports', verifyStaffToken, inventoryExportsRoutes);
app.use('/api/inventory-logs', verifyStaffToken, inventoryLogsRoutes);
app.use('/api/packaging-batches', verifyStaffToken, packagingBatchesRoutes);
app.use('/api/ingredient-packaging-batches', verifyStaffToken, ingredientPackagingBatchesRoutes);
app.use('/api/packaging-material-imports', verifyStaffToken, packagingMaterialImportsRoutes);
app.use('/api/packaging-material-logs', verifyStaffToken, packagingMaterialLogsRoutes);
app.use('/api/order-items', verifyStaffToken, orderItemsRoutes);

// Nhân viên thêm/sửa được (nhập kho hay gặp nguyên liệu, vật tư mới), nhưng xóa
// thì không: xóa một nguyên liệu sẽ làm hỏng mọi công thức đang dùng nó.
app.use('/api/ingredients', verifyStaffNoDelete, ingredientsRoutes);
app.use('/api/packaging-materials', verifyStaffNoDelete, packagingMaterialsRoutes);

// Chỉ xem. Công thức quyết định định lượng và giá vốn của từng món - nhân viên
// cần đọc để pha chế, nhưng sửa nó là việc của chủ quán. Khuyến mại cũng vậy:
// nhân viên áp mã cho khách được, tạo mã mới thì không.
app.use('/api/recipes', verifyStaffReadOnly, recipesRoutes);
app.use('/api/recipe-ingredients', verifyStaffReadOnly, recipeIngredientsRoutes);
app.use('/api/product-packaging-materials', verifyStaffReadOnly, productPackagingMaterialsRoutes);
app.use('/api/promotions', verifyStaffReadOnly, promotionsRoutes);
app.use('/api/branches', branchesRoutes); // per-route middleware inside (staff can read, only admin writes)

app.use((req, res) => {
  res.status(404).json({ error: 'Không tìm thấy tài nguyên' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Lỗi hệ thống, vui lòng thử lại sau' });
});

const port = process.env.PORT || 4000;
const server = http.createServer(app);
const io = initSocket(server);

server.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
