import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, DatePicker, Button, Space, Typography, Tooltip, Spin, Alert, Empty, Tag } from 'antd';
import {
  LeftOutlined,
  RightOutlined,
  ReloadOutlined,
  QuestionCircleOutlined,
  RiseOutlined,
  FallOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import dayjs, { Dayjs } from 'dayjs';
import { reportAPI, DailySummary, DailyBucket } from '../api/reportAPI';
import { THEME, formatVND, formatCompactVND, percentChange } from '../theme';
import useIsMobile from '../hooks/useIsMobile';
import { useAuth } from '../contexts/AuthContext';
import useCurrentUser from '../hooks/useCurrentUser';

const { Title, Text } = Typography;

const num = (value: number | string | null | undefined) => Number(value ?? 0);

const WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

// So sánh một chỉ số với kỳ trước và diễn giải thành câu tiếng Việt đọc được
// ngay, thay vì bắt người xem tự nhẩm hai con số.
const Comparison: React.FC<{ current: number; previous: number; label: string }> = ({
  current,
  previous,
  label,
}) => {
  const change = percentChange(current, previous);

  if (change === null) {
    return (
      <Text type="secondary" style={{ fontSize: 12 }}>
        {label} chưa có doanh thu để so sánh
      </Text>
    );
  }

  const isUp = change >= 0;
  const color = isUp ? THEME.success : THEME.danger;

  return (
    <span style={{ fontSize: 12, color, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      {isUp ? <RiseOutlined /> : <FallOutlined />}
      {isUp ? '+' : ''}
      {change.toFixed(0)}% so với {label}
    </span>
  );
};

const StatTile: React.FC<{
  label: string;
  value: string;
  hint?: string;
  accent?: string;
  footer?: React.ReactNode;
}> = ({ label, value, hint, accent = THEME.textDark, footer }) => (
  <div
    style={{
      background: THEME.bgCard,
      border: `1px solid ${THEME.borderLight}`,
      borderRadius: THEME.radiusCard,
      padding: '18px 20px',
      boxShadow: THEME.shadowCard,
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
      minWidth: 0,
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: THEME.textSecondary, fontSize: 13 }}>
      {label}
      {hint && (
        <Tooltip title={hint}>
          <QuestionCircleOutlined style={{ color: THEME.textMuted, fontSize: 12 }} />
        </Tooltip>
      )}
    </div>
    <div style={{ fontSize: 26, fontWeight: 700, color: accent, lineHeight: 1.15, wordBreak: 'break-word' }}>
      {value}
    </div>
    {footer}
  </div>
);

// Biểu đồ cột theo giờ. Vẽ bằng div thuần thay vì kéo thêm một thư viện biểu đồ
// cho đúng một hình - và như vậy nó cũng tự co giãn theo bề ngang màn hình.
const HourlyChart: React.FC<{ data: { hour: number; revenue: number | string; orders: number }[] }> = ({ data }) => {
  const byHour = useMemo(() => {
    const map = new Map(data.map((d) => [d.hour, { revenue: num(d.revenue), orders: d.orders }]));
    // Chỉ vẽ khoảng giờ thật sự có bán hàng, nới ra mỗi bên 1 tiếng cho dễ nhìn.
    // Vẽ đủ 24 giờ thì cột nào cũng bé xíu và phần lớn là khoảng trống ban đêm.
    const active = data.map((d) => d.hour);
    const from = active.length ? Math.max(0, Math.min(...active) - 1) : 6;
    const to = active.length ? Math.min(23, Math.max(...active) + 1) : 22;
    const hours: { hour: number; revenue: number; orders: number }[] = [];
    for (let h = from; h <= to; h += 1) {
      hours.push({ hour: h, revenue: map.get(h)?.revenue ?? 0, orders: map.get(h)?.orders ?? 0 });
    }
    return hours;
  }, [data]);

  const max = Math.max(...byHour.map((h) => h.revenue), 1);
  const peak = [...byHour].sort((a, b) => b.revenue - a.revenue)[0];

  if (data.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có đơn hoàn thành nào trong ngày" />;
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: 4,
          height: 150,
          overflowX: 'auto',
          paddingBottom: 4,
        }}
      >
        {byHour.map((h) => {
          const heightPct = (h.revenue / max) * 100;
          const isPeak = peak && h.hour === peak.hour && h.revenue > 0;
          return (
            <Tooltip
              key={h.hour}
              title={`${h.hour}:00–${h.hour}:59 · ${formatVND(h.revenue)} · ${h.orders} đơn`}
            >
              <div style={{ flex: '1 1 0', minWidth: 22, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <div style={{ flex: 1, width: '100%', display: 'flex', alignItems: 'flex-end' }}>
                  <div
                    style={{
                      width: '100%',
                      height: `${Math.max(heightPct, h.revenue > 0 ? 4 : 0)}%`,
                      minHeight: h.revenue > 0 ? 4 : 0,
                      background: isPeak ? THEME.primaryGreen : '#bbf7d0',
                      borderRadius: '4px 4px 0 0',
                      transition: 'height .2s',
                    }}
                  />
                </div>
                <div style={{ fontSize: 10, color: THEME.textMuted }}>{h.hour}h</div>
              </div>
            </Tooltip>
          );
        })}
      </div>
      {peak && peak.revenue > 0 && (
        <div style={{ marginTop: 10, fontSize: 13, color: THEME.textSecondary }}>
          Giờ cao điểm: <strong style={{ color: THEME.textDark }}>{peak.hour}h–{peak.hour + 1}h</strong>
          {' · '}
          {formatVND(peak.revenue)} ({peak.orders} đơn)
        </div>
      )}
    </div>
  );
};

const DailyRevenue: React.FC = () => {
  const isMobile = useIsMobile();
  // Đổi chi nhánh trên Header sẽ tăng branchVersion, kéo theo lần tải lại số liệu.
  const { branchVersion } = useAuth();
  const [date, setDate] = useState<Dayjs>(dayjs());
  const [data, setData] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { isStaff } = useCurrentUser();

  const fetchSummary = useCallback(async (target: Dayjs) => {
    try {
      setLoading(true);
      setError(null);
      // format() theo giờ máy người dùng - đúng cái ngày họ nhìn thấy trên lịch.
      // Không dùng toISOString() vì nó quy về UTC và sẽ lùi một ngày với mọi thời
      // điểm trước 7h sáng giờ Việt Nam.
      const result = await reportAPI.getDailySummary(target.format('YYYY-MM-DD'));
      setData(result);
    } catch (err: any) {
      if (err?.code === 'ECONNABORTED' || !err?.response) {
        setError('Không nhận được phản hồi từ máy chủ. Máy chủ có thể đang khởi động (~30 giây) hoặc mạng bị gián đoạn.');
      } else {
        setError(err?.response?.data?.error || 'Không tải được số liệu của ngày này.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSummary(date);
  }, [date, branchVersion, fetchSummary]);

  const today = data?.today ?? ({} as DailyBucket);
  const yesterday = data?.yesterday ?? ({} as DailyBucket);
  const lastWeek = data?.last_week ?? ({} as DailyBucket);

  const isToday = date.isSame(dayjs(), 'day');
  const isFuture = date.isAfter(dayjs(), 'day');

  const dayLabel = `${WEEKDAYS[date.day()]}, ${date.format('DD/MM/YYYY')}`;

  return (
    <div style={{ padding: isMobile ? 0 : '0 8px 24px' }}>
      {/* Thanh điều hướng ngày */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 12,
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 20,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <Title level={4} style={{ margin: 0, color: THEME.textDark, fontSize: isMobile ? 18 : 22 }}>
            {isToday ? 'Doanh thu hôm nay' : 'Doanh thu theo ngày'}
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>{dayLabel}</Text>
        </div>

        <Space wrap>
          <Button icon={<LeftOutlined />} onClick={() => setDate(date.subtract(1, 'day'))}>
            {!isMobile && 'Hôm trước'}
          </Button>
          <DatePicker
            value={date}
            onChange={(value) => value && setDate(value)}
            format="DD/MM/YYYY"
            allowClear={false}
            // Không cho chọn ngày tương lai - chưa xảy ra thì không có gì để xem.
            disabledDate={(current) => current && current.isAfter(dayjs(), 'day')}
          />
          <Button
            icon={<RightOutlined />}
            disabled={isToday}
            onClick={() => setDate(date.add(1, 'day'))}
          >
            {!isMobile && 'Hôm sau'}
          </Button>
          {!isToday && <Button onClick={() => setDate(dayjs())}>Về hôm nay</Button>}
          <Button icon={<ReloadOutlined />} onClick={() => fetchSummary(date)} loading={loading}>
            {!isMobile && 'Tải lại'}
          </Button>
        </Space>
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          message="Không tải được số liệu"
          description={
            <div>
              {error}
              <div style={{ marginTop: 8 }}>
                <Button size="small" onClick={() => fetchSummary(date)}>Thử lại</Button>
              </div>
            </div>
          }
          style={{ marginBottom: 20 }}
        />
      )}

      {isFuture && !error && (
        <Alert type="info" showIcon message="Ngày này chưa tới nên chưa có số liệu." style={{ marginBottom: 20 }} />
      )}

      <Spin spinning={loading}>
        {/* Ba con số quan trọng nhất */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(auto-fit, minmax(${isMobile ? 150 : 220}px, 1fr))`,
            gap: 16,
            marginBottom: 16,
          }}
        >
          <StatTile
            label="Doanh thu"
            hint="Tổng tiền của các đơn ĐÃ HOÀN THÀNH trong ngày. Đơn đang chờ và đơn đã hủy không được tính."
            value={formatVND(num(today.doanh_thu))}
            accent={THEME.primaryGreen}
            footer={<Comparison current={num(today.doanh_thu)} previous={num(yesterday.doanh_thu)} label="hôm qua" />}
          />

          {!isStaff && (
            <StatTile
              label="Lợi nhuận"
              hint="Doanh thu trừ đi giá vốn nguyên liệu (chốt lúc trừ kho), vật tư đóng gói và phí giao hàng thực tế."
              value={formatVND(num(today.loi_nhuan))}
              accent={num(today.loi_nhuan) >= 0 ? THEME.textDark : THEME.danger}
              footer={
                num(today.doanh_thu) > 0 ? (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Biên lợi nhuận {((num(today.loi_nhuan) / num(today.doanh_thu)) * 100).toFixed(1)}%
                  </Text>
                ) : undefined
              }
            />
          )}

          <StatTile
            label="Đơn hoàn thành"
            hint="Số đơn đã giao xong trong ngày."
            value={`${today.so_don ?? 0} đơn`}
            footer={
              <Text type="secondary" style={{ fontSize: 12 }}>
                Trung bình {formatVND(num(today.trung_binh_don))}/đơn
              </Text>
            }
          />
        </div>

        {/* Cơ cấu chi phí - chỉ chủ quán mới thấy */}
        {!isStaff && (
          <Card
            size="small"
            variant="borderless"
            style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 16 }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: isMobile ? 12 : 32, alignItems: 'center' }}>
              <Tooltip title="Tiền nguyên liệu thực tế đã trừ khỏi kho cho các đơn trong ngày.">
                <span style={{ fontSize: 13, color: THEME.textSecondary }}>
                  Giá vốn <strong style={{ color: THEME.textDark }}>{formatVND(num(today.gia_von))}</strong>
                </span>
              </Tooltip>
              <Tooltip title="Ly, hộp, túi, ống hút... mà nhân viên ghi nhận đã dùng khi xác nhận xử lý đơn.">
                <span style={{ fontSize: 13, color: THEME.textSecondary }}>
                  Vật tư <strong style={{ color: THEME.textDark }}>{formatVND(num(today.vat_tu))}</strong>
                </span>
              </Tooltip>
              <Tooltip title="Phí giao hàng thực tế trả cho shipper, nhập lúc hoàn thành đơn.">
                <span style={{ fontSize: 13, color: THEME.textSecondary }}>
                  Phí ship <strong style={{ color: THEME.textDark }}>{formatVND(num(today.phi_ship))}</strong>
                </span>
              </Tooltip>
              <span style={{ fontSize: 13, color: THEME.textSecondary, marginLeft: 'auto' }}>
                <Comparison
                  current={num(today.doanh_thu)}
                  previous={num(lastWeek.doanh_thu)}
                  label={`${WEEKDAYS[date.day()].toLowerCase()} tuần trước`}
                />
              </span>
            </div>
          </Card>
        )}

        {/* Doanh thu theo giờ */}
        <Card
          variant="borderless"
          style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 16 }}
          title={
            <Space size={6}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>Doanh thu theo giờ</span>
              <Tooltip title="Giúp biết nên xếp ca đông người vào khung giờ nào, và chuẩn bị nguyên liệu trước giờ cao điểm.">
                <QuestionCircleOutlined style={{ color: THEME.textMuted, fontSize: 13 }} />
              </Tooltip>
            </Space>
          }
        >
          <HourlyChart data={data?.hourly ?? []} />
        </Card>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: 16,
          }}
        >
          {/* Bán chạy trong ngày */}
          <Card
            variant="borderless"
            style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle }}
            title={<span style={{ fontSize: 15, fontWeight: 600 }}>Bán chạy trong ngày</span>}
          >
            {(data?.top_products?.length ?? 0) === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có món nào bán được" />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {data!.top_products.map((product, index) => {
                  const top = num(data!.top_products[0].quantity_sold) || 1;
                  const pct = (product.quantity_sold / top) * 100;
                  return (
                    <div key={product.product_name}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, marginBottom: 4 }}>
                        <span style={{ color: THEME.textDark, fontWeight: 500, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {index + 1}. {product.product_name}
                        </span>
                        <span style={{ color: THEME.textSecondary, whiteSpace: 'nowrap' }}>
                          {product.quantity_sold} món · {formatCompactVND(product.revenue)}
                        </span>
                      </div>
                      {/* Thanh tỉ lệ so với món bán chạy nhất trong ngày, thay vì
                          so với một con số mốc cố định gõ cứng trong mã nguồn. */}
                      <div style={{ height: 6, background: THEME.borderLight, borderRadius: 3, overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', background: THEME.primaryGreen, borderRadius: 3 }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Nguyên liệu cần nhập */}
          <Card
            variant="borderless"
            style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle }}
            title={
              <Space size={6}>
                <span style={{ fontSize: 15, fontWeight: 600 }}>Nguyên liệu cần nhập</span>
                <Tooltip title="Nguyên liệu có tồn kho đã chạm hoặc xuống dưới ngưỡng cảnh báo bạn đặt ở trang Nguyên liệu.">
                  <QuestionCircleOutlined style={{ color: THEME.textMuted, fontSize: 13 }} />
                </Tooltip>
              </Space>
            }
            extra={<Link to="/inventory">Đi nhập kho</Link>}
          >
            {(data?.low_stock?.length ?? 0) === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={<Text type="secondary">Mọi nguyên liệu đều trên ngưỡng an toàn</Text>}
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data!.low_stock.map((item) => (
                  <div
                    key={item.ingredient_name}
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 13 }}
                  >
                    <span style={{ color: THEME.textDark, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <WarningOutlined style={{ color: THEME.warning, marginRight: 6 }} />
                      {item.ingredient_name}
                    </span>
                    <Tag color={item.stock <= 0 ? 'error' : 'warning'} bordered={false} style={{ margin: 0, whiteSpace: 'nowrap' }}>
                      còn {item.stock}{item.unit ? ` ${item.unit}` : ''} / ngưỡng {item.warning_threshold}
                    </Tag>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </Spin>
    </div>
  );
};

export default DailyRevenue;
