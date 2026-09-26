-- =====================================================
-- CHỐT MÚI GIỜ CHO CÁC CỘT THỜI GIAN
--
-- BỐI CẢNH (đã kiểm chứng trực tiếp trên database đang chạy):
--   - Mọi cột created_at đều là `timestamp without time zone`, mặc định
--     CURRENT_TIMESTAMP.
--   - Dữ liệu đang có lưu GIỜ VIỆT NAM (đơn đặt 15:47 chiều lưu là 15:47).
--   - Nhưng session mặc định của database là UTC, nên CURRENT_TIMESTAMP trả về
--     giờ UTC.
--
-- Nghĩa là: các bản ghi mới đang có nguy cơ lưu giờ UTC trong khi bản ghi cũ lưu
-- giờ Việt Nam - lệch nhau 7 tiếng ngay trong cùng một cột. Mọi báo cáo "doanh
-- thu theo ngày" sẽ sai, và sai theo kiểu rất khó phát hiện vì chỉ lệch ở các
-- đơn đầu/cuối ngày.
--
-- CÁCH SỬA: chốt mặc định thành (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh') - luôn
-- cho ra giờ Việt Nam bất kể session đang đặt múi giờ nào, bất kể máy chủ triển
-- khai ở đâu. Không phụ thuộc vào cấu hình bên ngoài nữa.
--
-- An toàn khi chạy lại nhiều lần. KHÔNG đụng tới dữ liệu sẵn có - chỉ đổi giá
-- trị mặc định cho các bản ghi từ nay về sau.
-- =====================================================

DO $$
DECLARE
  target RECORD;
BEGIN
  FOR target IN
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_name = c.table_name AND t.table_schema = c.table_schema
    WHERE c.table_schema = 'public'
      AND t.table_type = 'BASE TABLE'
      AND c.data_type = 'timestamp without time zone'
      AND c.column_default IS NOT NULL
      -- Chỉ đổi những cột đang dùng CURRENT_TIMESTAMP/now() mặc định; cột nào đã
      -- được chỉnh riêng thì để yên.
      AND (c.column_default ILIKE '%CURRENT_TIMESTAMP%' OR c.column_default ILIKE '%now()%')
      AND c.column_default NOT ILIKE '%AT TIME ZONE%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT (NOW() AT TIME ZONE %L)',
      target.table_name, target.column_name, 'Asia/Ho_Chi_Minh'
    );
    RAISE NOTICE 'Đã chốt múi giờ mặc định cho %.%', target.table_name, target.column_name;
  END LOOP;
END $$;

-- Kiểm tra lại sau khi chạy: mọi dòng đều phải hiện "AT TIME ZONE".
--
--   SELECT table_name, column_name, column_default
--   FROM information_schema.columns
--   WHERE table_schema = 'public' AND column_name = 'created_at'
--   ORDER BY table_name;
