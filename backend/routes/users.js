const express = require('express');
const router = express.Router();
const usersController = require('../controllers/users');
const { verifyToken, verifyAdminToken } = require('../middleware/authMiddleware');

// Public routes (không cần xác thực)
router.post('/register/admin', usersController.registerAdmin);
router.post('/register', usersController.register);
router.post('/login', usersController.login);
router.post('/login/google', usersController.googleLoginWithIdToken);
router.post('/login/google/code', usersController.googleLoginWithCode);

// Protected routes (cần xác thực token)
//
// API key là "chìa khóa" của web bán hàng ngoài: đổi nó là storefront đang chạy
// mất kết nối ngay lập tức. Nên cả việc ĐỌC lẫn việc TẠO LẠI đều chỉ dành cho
// chủ cửa hàng. Trước đây hai route này dùng verifyToken, nghĩa là bất kỳ tài
// khoản nào có shop_id (nhân viên, cả khách hàng) cũng gọi thẳng API được -
// giao diện có giấu menu API Key với nhân viên, nhưng endpoint vẫn để ngỏ.
router.get('/current-shop', verifyAdminToken, usersController.getCurrentShopApiKey);
router.put('/current-shop/regenerate-key', verifyAdminToken, usersController.regenerateApiKey);
router.get('/staff', verifyAdminToken, usersController.getStaffs);
router.post('/', verifyAdminToken, usersController.createStaff);
router.get('/', verifyAdminToken, usersController.getAllUsers);
router.get('/:id', verifyAdminToken, usersController.getUserById);
router.put('/:id', verifyAdminToken, usersController.updateStaff);
router.delete('/:id', verifyAdminToken, usersController.deleteStaff);

module.exports = router;
