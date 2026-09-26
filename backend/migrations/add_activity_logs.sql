-- =====================================================
-- NHẬT KÝ THAO TÁC
--
-- Khi cửa hàng có nhiều nhân viên cùng dùng một hệ thống, câu hỏi "ai huỷ đơn
-- này?", "ai sửa giá món kia lúc nào?" trở thành chuyện thường ngày - và hiện
-- không có cách nào trả lời. Bảng này ghi lại mọi thao tác thay đổi dữ liệu
-- quan trọng.
--
-- An toàn khi chạy lại nhiều lần.
-- =====================================================

CREATE TABLE IF NOT EXISTS activity_logs (
  id            SERIAL PRIMARY KEY,
  shop_id       INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  branch_id     INTEGER REFERENCES branches(id) ON DELETE SET NULL,

  -- Ghi kèm cả tên người thao tác tại thời điểm đó, không chỉ user_id: nhân viên
  -- nghỉ việc và bị xoá tài khoản thì nhật ký vẫn phải đọc được.
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name     TEXT,
  user_role     TEXT,

  action        TEXT NOT NULL,   -- 'order.cancel', 'product.update', ...
  entity_type   TEXT NOT NULL,   -- 'order' | 'product' | 'ingredient' | ...
  entity_id     INTEGER,
  entity_label  TEXT,            -- mã đơn / tên sản phẩm, để đọc nhật ký không phải tra ngược

  -- Chi tiết thay đổi (giá cũ -> giá mới, trạng thái cũ -> mới...). Để dạng jsonb
  -- vì mỗi loại thao tác cần ghi những trường khác nhau.
  detail        JSONB,

  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Truy vấn thường gặp: "nhật ký của cửa hàng này, mới nhất trước".
CREATE INDEX IF NOT EXISTS idx_activity_logs_shop_created
  ON activity_logs(shop_id, created_at DESC);

-- Lọc theo loại thao tác và theo người thực hiện.
CREATE INDEX IF NOT EXISTS idx_activity_logs_action ON activity_logs(shop_id, action);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user   ON activity_logs(shop_id, user_id);

-- Tra ngược lịch sử của một bản ghi cụ thể ("đơn DH0123 đã qua tay những ai").
CREATE INDEX IF NOT EXISTS idx_activity_logs_entity
  ON activity_logs(shop_id, entity_type, entity_id);
