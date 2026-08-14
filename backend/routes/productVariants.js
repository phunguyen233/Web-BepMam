const express = require('express');
const router = express.Router();
const productVariantsController = require('../controllers/productVariants');
const usersController = require('../controllers/users');

// Public routes (accessible with API key or token)
router.get('/', productVariantsController.getAllVariants);
router.get('/stock-sufficiency', productVariantsController.getStockSufficiency);
router.get('/:id', productVariantsController.getVariantById);

// Protected routes (require token)
router.post('/', usersController.verifyToken, productVariantsController.createVariant);
router.put('/:id', usersController.verifyToken, productVariantsController.updateVariant);
router.patch('/:id/toggle', usersController.verifyToken, productVariantsController.toggleVariant);
router.delete('/:id', usersController.verifyToken, productVariantsController.deleteVariant);

module.exports = router;
