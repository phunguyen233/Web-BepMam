const express = require('express');
const router = express.Router();
const ingredientPackagingBatchesController = require('../controllers/ingredientPackagingBatches');

router.get('/', ingredientPackagingBatchesController.getAllBatches);
router.post('/', ingredientPackagingBatchesController.createBatch);
router.delete('/:id', ingredientPackagingBatchesController.deleteBatch);

module.exports = router;
