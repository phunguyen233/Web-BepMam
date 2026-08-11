const express = require('express');
const router = express.Router();
const promotionsController = require('../controllers/promotions');

router.get('/validate', promotionsController.validatePromotionCode);
router.get('/', promotionsController.getAllPromotions);
router.get('/:id', promotionsController.getPromotionById);
router.post('/', promotionsController.createPromotion);
router.put('/:id', promotionsController.updatePromotion);
router.patch('/:id/toggle', promotionsController.togglePromotion);

module.exports = router;
