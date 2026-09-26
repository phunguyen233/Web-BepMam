const express = require('express');
const router = express.Router();
const reportsController = require('../controllers/reports');
const { verifyAdminToken, verifyStaffToken } = require('../middleware/authMiddleware');

// Phải đứng TRƯỚC '/:reportKey', nếu không route động sẽ nuốt mất đường dẫn này
// và coi 'daily-summary' là một loại báo cáo không tồn tại.

// Tổng kết ngày là trang DOANH THU - chỉ chủ quán.
//
// Bản đầu dùng verifyToken và chỉ cắt lợi nhuận/giá vốn cho nhân viên, nhưng vẫn
// trả về doanh_thu - tức là nhân viên gọi thẳng API là đọc được doanh thu, đúng
// thứ không được phép. Khoá cả endpoint thì gọn và chắc hơn cắt từng trường.
router.get('/daily-summary', verifyAdminToken, reportsController.getDailySummary);

// Trang chủ thì nhân viên có dùng - controller tự bỏ doanh thu/lợi nhuận và chỉ
// trả về phần vận hành (số đơn, đơn đang chờ, nguyên liệu sắp hết, món bán chạy).
router.get('/dashboard-summary', verifyStaffToken, reportsController.getDashboardSummary);

// Soát chất lượng số liệu - chỉ chủ quán, vì đây là việc sửa gốc dữ liệu.
router.get('/data-health', verifyAdminToken, reportsController.getDataHealth);

router.get('/:reportKey', verifyAdminToken, reportsController.getReport);

module.exports = router;
