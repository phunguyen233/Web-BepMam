const express = require('express');
const router = express.Router();
const branchesController = require('../controllers/branches');
const { verifyToken, verifyAdminToken } = require('../middleware/authMiddleware');

// Staff can read the branch list (e.g. to show their own branch's name), but
// only the shop owner/admin can create, edit, delete, or change the default.
router.get('/', verifyToken, branchesController.getAllBranches);
router.post('/', verifyAdminToken, branchesController.createBranch);
router.put('/:id', verifyAdminToken, branchesController.updateBranch);
router.put('/:id/set-default', verifyAdminToken, branchesController.setDefaultBranch);
router.delete('/:id', verifyAdminToken, branchesController.deleteBranch);

module.exports = router;
