const express = require('express');
const router = express.Router();
const controller = require('../controllers/push');
const { verifyToken } = require('../middleware/authMiddleware');

// Cả chủ quán lẫn nhân viên đều nên nhận được thông báo đơn mới - nhân viên là
// người trực tiếp xử lý đơn.
router.get('/public-key', verifyToken, controller.getPublicKey);
router.post('/subscribe', verifyToken, controller.subscribe);
router.post('/unsubscribe', verifyToken, controller.unsubscribe);

module.exports = router;
