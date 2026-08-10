const express = require('express');
const router = express.Router();
const packagingBatchesController = require('../controllers/packagingBatches');

router.get('/', packagingBatchesController.getAllBatches);
router.post('/preview', packagingBatchesController.previewBatch);
router.post('/', packagingBatchesController.createBatch);
router.delete('/:id', packagingBatchesController.deleteBatch);

module.exports = router;
