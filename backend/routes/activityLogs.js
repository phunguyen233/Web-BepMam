const express = require('express');
const router = express.Router();
const controller = require('../controllers/activityLogs');
const { verifyAdminToken } = require('../middleware/authMiddleware');

// Chỉ chủ cửa hàng được xem nhật ký: đây là công cụ để giám sát nhân viên, nên
// chính nhân viên không được đọc (và càng không được biết cái gì có/không bị ghi).
router.get('/', verifyAdminToken, controller.getActivityLogs);

module.exports = router;
