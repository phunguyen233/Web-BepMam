const db = require('../config/db');

// Resolves the branch id a request is currently scoped to, or null for "no
// branch filter" (see all branches of the shop):
// - staff: always their pinned branch_id from the JWT - tamper-proof, they
//   can never see/write another branch's data regardless of what a client sends.
// - admin/superadmin: whichever branch they picked via the X-Branch-Id header
//   (the frontend branch switcher), validated to belong to their own shop.
//   Missing/invalid/foreign header => null, meaning "Tất cả chi nhánh".
// - shop (public storefront, x-api-key auth): always null - the storefront
//   stays branch-agnostic and shows/accepts orders for the whole shop.
const getEffectiveBranchId = async (req) => {
  const role = req.user?.role;

  if (role === 'staff') {
    return req.user?.branch_id || null;
  }

  if (role === 'admin' || role === 'superadmin') {
    const headerVal = req.headers['x-branch-id'];
    if (!headerVal) return null;
    const branchId = Number(headerVal);
    if (!Number.isInteger(branchId) || branchId <= 0) return null;

    const result = await db.query(
      'SELECT id FROM branches WHERE id = $1 AND shop_id = $2',
      [branchId, req.user.shop_id]
    );
    return result.rows.length > 0 ? branchId : null;
  }

  return null;
};

// The shop's single designated default branch - existing (pre-branch) data
// and any write that happens without an explicit branch in context (storefront
// orders, or an admin creating something while viewing "Tất cả chi nhánh")
// gets stamped with this so branch_id is never left dangling as NULL going forward.
const getDefaultBranchId = async (shopId, client = db) => {
  const result = await client.query(
    'SELECT id FROM branches WHERE shop_id = $1 AND is_default = TRUE',
    [shopId]
  );
  return result.rows.length > 0 ? result.rows[0].id : null;
};

// What branch_id a newly-created row should get: the request's effective
// branch if it has one, otherwise the shop's default branch.
const resolveBranchForWrite = async (req, client = db) => {
  const effective = await getEffectiveBranchId(req);
  if (effective) return effective;
  return getDefaultBranchId(req.user.shop_id, client);
};

module.exports = { getEffectiveBranchId, getDefaultBranchId, resolveBranchForWrite };
