-- =====================================================
-- BRANCH SUPPORT - follow-up migration
-- Run this AFTER the branches table + branch_id columns
-- migration you already applied. Safe to re-run (idempotent).
-- =====================================================

-- Every shop needs exactly one "default" branch: existing rows (branch_id
-- currently NULL everywhere) get backfilled into it, and any write path that
-- doesn't have an explicit branch in context (the public storefront, or an
-- admin viewing "Tất cả chi nhánh") falls back to it.
ALTER TABLE branches ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_branches_one_default_per_shop
ON branches(shop_id) WHERE is_default = TRUE;

-- One default branch per shop that doesn't already have one.
INSERT INTO branches (shop_id, code, name, is_active, is_default)
SELECT s.id, 'MAIN', 'Chi nhánh chính', TRUE, TRUE
FROM shops s
WHERE NOT EXISTS (SELECT 1 FROM branches b WHERE b.shop_id = s.id AND b.is_default = TRUE);

-- Pin staff accounts to one branch (NULL = admin/owner, not pinned - they use
-- the branch switcher instead). Existing staff are left NULL; the shop owner
-- assigns them a branch from the Nhân viên page.
ALTER TABLE users ADD COLUMN IF NOT EXISTS branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_users_branch_id ON users(branch_id);

-- Backfill every existing row (branch_id IS NULL) into its shop's default branch.
UPDATE customers c SET branch_id = b.id
FROM branches b WHERE b.shop_id = c.shop_id AND b.is_default = TRUE AND c.branch_id IS NULL;

UPDATE categories c SET branch_id = b.id
FROM branches b WHERE b.shop_id = c.shop_id AND b.is_default = TRUE AND c.branch_id IS NULL;

UPDATE products p SET branch_id = b.id
FROM branches b WHERE b.shop_id = p.shop_id AND b.is_default = TRUE AND p.branch_id IS NULL;

UPDATE promotions p SET branch_id = b.id
FROM branches b WHERE b.shop_id = p.shop_id AND b.is_default = TRUE AND p.branch_id IS NULL;

UPDATE orders o SET branch_id = b.id
FROM branches b WHERE b.shop_id = o.shop_id AND b.is_default = TRUE AND o.branch_id IS NULL;

UPDATE ingredients i SET branch_id = b.id
FROM branches b WHERE b.shop_id = i.shop_id AND b.is_default = TRUE AND i.branch_id IS NULL;

UPDATE packaging_materials pm SET branch_id = b.id
FROM branches b WHERE b.shop_id = pm.shop_id AND b.is_default = TRUE AND pm.branch_id IS NULL;

UPDATE inventory_imports ii SET branch_id = b.id
FROM branches b WHERE b.shop_id = ii.shop_id AND b.is_default = TRUE AND ii.branch_id IS NULL;

UPDATE inventory_exports ie SET branch_id = b.id
FROM branches b WHERE b.shop_id = ie.shop_id AND b.is_default = TRUE AND ie.branch_id IS NULL;

UPDATE inventory_logs il SET branch_id = b.id
FROM branches b WHERE b.shop_id = il.shop_id AND b.is_default = TRUE AND il.branch_id IS NULL;

UPDATE packaging_batches pb SET branch_id = b.id
FROM branches b WHERE b.shop_id = pb.shop_id AND b.is_default = TRUE AND pb.branch_id IS NULL;

UPDATE packaging_logs pl SET branch_id = b.id
FROM branches b WHERE b.shop_id = pl.shop_id AND b.is_default = TRUE AND pl.branch_id IS NULL;

UPDATE ingredient_packaging_batches ipb SET branch_id = b.id
FROM branches b WHERE b.shop_id = ipb.shop_id AND b.is_default = TRUE AND ipb.branch_id IS NULL;

UPDATE ingredient_packaging_logs ipl SET branch_id = b.id
FROM branches b WHERE b.shop_id = ipl.shop_id AND b.is_default = TRUE AND ipl.branch_id IS NULL;
