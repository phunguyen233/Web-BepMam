const express = require('express');
const router = express.Router();
const packagingMaterialImportsController = require('../controllers/packagingMaterialImports');

router.get('/', packagingMaterialImportsController.getAllPackagingMaterialImports);
router.get('/:id', packagingMaterialImportsController.getPackagingMaterialImportById);
router.post('/', packagingMaterialImportsController.createPackagingMaterialImport);
router.put('/:id', packagingMaterialImportsController.updatePackagingMaterialImport);
router.delete('/:id', packagingMaterialImportsController.deletePackagingMaterialImport);

module.exports = router;
