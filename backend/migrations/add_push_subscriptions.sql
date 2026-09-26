-- =====================================================
-- ĐĂNG KÝ NHẬN THÔNG BÁO ĐẨY (Web Push)
--
-- Cho phép chủ quán nhận thông báo đơn mới ngay cả khi đã đóng tab trình duyệt -
-- khác với thông báo qua socket hiện tại, vốn chỉ chạy khi trang đang mở.
--
-- An toàn khi chạy lại nhiều lần.
-- =====================================================

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          SERIAL PRIMARY KEY,
  shop_id     INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  branch_id   INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  user_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,

  -- endpoint là định danh duy nhất của một trình duyệt trên một thiết bị.
  -- UNIQUE để cài lại/đăng ký lại trên cùng máy không sinh ra bản ghi trùng
  -- (và người dùng không bị rung hai lần cho cùng một đơn).
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,

  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_shop ON push_subscriptions(shop_id);
