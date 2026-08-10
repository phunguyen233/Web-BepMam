const express = require('express');
const router = express.Router();
const packagingMaterialsController = require('../controllers/packagingMaterials');

router.get('/', packagingMaterialsController.getAllPackagingMaterials);
router.get('/:id', packagingMaterialsController.getPackagingMaterialById);
router.post('/', packagingMaterialsController.createPackagingMaterial);
router.put('/:id', packagingMaterialsController.updatePackagingMaterial);
router.delete('/:id', packagingMaterialsController.deletePackagingMaterial);

module.exports = router;
