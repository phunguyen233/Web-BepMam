-- =====================================================
-- Lets "Đóng gói sản phẩm" (packaging_batches) also consume packaging
-- materials (vật tư đi kèm túi), and lets deleting a batch restore them.
-- Mirrors how inventory_logs.export_id attributes a deduction back to
-- the export that caused it.
-- =====================================================

ALTER TABLE packaging_material_logs
ADD COLUMN IF NOT EXISTS packaging_batch_id INTEGER REFERENCES packaging_batches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_packaging_material_logs_batch_id
ON packaging_material_logs(packaging_batch_id);
