const express = require('express');
const router = express.Router();
const inventoryExportsController = require('../controllers/inventoryExports');

router.get('/', inventoryExportsController.getAllExports);
router.get('/:id', inventoryExportsController.getExportById);
router.post('/', inventoryExportsController.createExport);
router.delete('/:id', inventoryExportsController.deleteExport);

module.exports = router;
