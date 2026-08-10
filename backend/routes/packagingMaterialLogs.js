const express = require('express');
const router = express.Router();
const packagingMaterialLogsController = require('../controllers/packagingMaterialLogs');

router.get('/', packagingMaterialLogsController.getAllPackagingMaterialLogs);
router.get('/:id', packagingMaterialLogsController.getPackagingMaterialLogById);
router.post('/', packagingMaterialLogsController.createPackagingMaterialLog);
router.put('/:id', packagingMaterialLogsController.updatePackagingMaterialLog);
router.delete('/:id', packagingMaterialLogsController.deletePackagingMaterialLog);

module.exports = router;
