const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const http = require('http');
const { initSocket } = require('./utils/socket');

dotenv.config();

const { verifyAdminToken, verifyToken, verifyApiKey, verifyTokenOrApiKey } = require('./middleware/authMiddleware');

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
app.use('/api/products', verifyTokenOrApiKey, productsRoutes);
app.use('/api/product-variants', verifyTokenOrApiKey, productVariantsRoutes);
app.use('/api/categories', verifyTokenOrApiKey, categoriesRoutes);
app.use('/api/units', verifyTokenOrApiKey, unitsRoutes);
app.use('/api/customers', verifyTokenOrApiKey, customersRoutes);
app.use('/api/orders', verifyTokenOrApiKey, ordersRoutes);

// Protected routes (need admin token)
app.use('/api/shops/admin', verifyAdminToken, shopsRoutes);
app.use('/api/admin', verifyAdminToken, adminRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/order-items', verifyAdminToken, orderItemsRoutes);
app.use('/api/ingredients', verifyAdminToken, ingredientsRoutes);
app.use('/api/packaging-materials', verifyAdminToken, packagingMaterialsRoutes);
app.use('/api/recipes', verifyAdminToken, recipesRoutes);
app.use('/api/recipe-ingredients', verifyAdminToken, recipeIngredientsRoutes);
app.use('/api/inventory-imports', verifyAdminToken, inventoryImportsRoutes);
app.use('/api/inventory-logs', verifyAdminToken, inventoryLogsRoutes);
app.use('/api/packaging-batches', verifyAdminToken, packagingBatchesRoutes);
app.use('/api/ingredient-packaging-batches', verifyAdminToken, ingredientPackagingBatchesRoutes);
app.use('/api/packaging-material-imports', verifyAdminToken, packagingMaterialImportsRoutes);
app.use('/api/packaging-material-logs', verifyAdminToken, packagingMaterialLogsRoutes);
app.use('/api/promotions', verifyAdminToken, promotionsRoutes);
app.use('/api/inventory-exports', verifyAdminToken, inventoryExportsRoutes);
app.use('/api/product-packaging-materials', verifyAdminToken, productPackagingMaterialsRoutes);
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
