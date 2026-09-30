import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, Table, Typography, DatePicker, Radio, Space, Button, Alert, Spin, Tooltip, Empty } from 'antd';
import { ReloadOutlined, QuestionCircleOutlined, WarningOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';

import { reportAPI, CustomerCostRow } from '../api/reportAPI';
import { describeApiError } from '../api/axiosClient';
import { useAuth } from '../contexts/AuthContext';
import { THEME, formatVND } from '../theme';

const { Title, Text, Paragraph } = Typography;
const { RangePicker } = DatePicker;

const num = (v: number | string | null | undefined) => Number(v ?? 0);

// Trang theo dõi PHÍ SHIP và CHI PHÍ theo ngày cho từng khách hàng.
//
// Lý do trang này đáng tồn tại riêng: hai khoản chi lớn nhất sau giá vốn là tiền
// trả shipper và vật tư đóng gói, nhưng cả hai đang nằm rải trong từng đơn nên
// không ai nhìn ra tổng. Số thật lúc dựng trang này: cửa hàng thu của khách
// 121.000đ tiền ship nhưng trả shipper 5.901.000đ - lỗ 5,78 triệu, xấp xỉ 2/3
// tổng giá vốn. Gộp lại theo khách thì thấy ngay ai đang là gánh nặng vận chuyển.

type Mode = 'by_customer_day' | 'by_customer' | 'by_day';

const ShippingCost: React.FC = () => {
  const { branchVersion } = useAuth();
  const [mode, setMode] = useState<Mode>('by_customer_day');
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().startOf('month'), dayjs()]);
  const [rows, setRows] = useState<CustomerCostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setRows(await reportAPI.getCustomerCost({
        type: mode,
        startDate: range[0].format('YYYY-MM-DD'),
        endDate: range[1].format('YYYY-MM-DD'),
      }));
    } catch (err: any) {
      setError(describeApiError(err, 'Không tải được số liệu phí ship.').message);
    } finally {
      setLoading(false);
    }
  }, [mode, range]);

  useEffect(() => {
    fetchData();
  }, [fetchData, branchVersion]);

  // Tổng của đúng khoảng đang xem, tính từ các dòng đã lấy về để con số trên thẻ
  // và con số trong bảng không bao giờ lệch nhau.
  const totals = useMemo(() => rows.reduce((acc, r) => ({
    so_don: acc.so_don + num(r.so_don),
    doanh_thu: acc.doanh_thu + num(r.doanh_thu),
    ship_thu: acc.ship_thu + num(r.ship_thu),
    ship_tra: acc.ship_tra + num(r.ship_tra),
    gia_von: acc.gia_von + num(r.gia_von),
    vat_tu: acc.vat_tu + num(r.vat_tu),
    loi_nhuan: acc.loi_nhuan + num(r.loi_nhuan),
  }), { so_don: 0, doanh_thu: 0, ship_thu: 0, ship_tra: 0, gia_von: 0, vat_tu: 0, loi_nhuan: 0 }), [rows]);

  const shipGap = totals.ship_thu - totals.ship_tra;

  const money = (v: number | string) => formatVND(v);

  // Cột chênh lệch ship: tô đỏ khi âm để mắt bắt được ngay dòng đang lỗ.
  const gapCell = (v: number | string) => {
    const n = num(v);
    if (n === 0) return <Text type="secondary">—</Text>;
    return (
      <Text strong style={{ color: n < 0 ? THEME.danger : THEME.success, whiteSpace: 'nowrap' }}>
        {n > 0 ? '+' : ''}{formatVND(n)}
      </Text>
    );
  };

  const columns = useMemo(() => {
    const cols: any[] = [];
    if (mode !== 'by_customer') {
      cols.push({
        title: 'Ngày',
        dataIndex: 'date',
        key: 'date',
        width: 110,
        render: (v: string) => dayjs(v).format('DD/MM/YYYY'),
      });
    }
    if (mode !== 'by_day') {
      cols.push({
        title: 'Khách hàng',
        dataIndex: 'customer_name',
        key: 'customer_name',
        render: (v: string, r: CustomerCostRow) => (
          <div style={{ lineHeight: 1.4 }}>
            <Text strong>{v}</Text>
            {r.phone && <div><Text type="secondary" style={{ fontSize: 12 }}>{r.phone}</Text></div>}
          </div>
        ),
      });
    }
    cols.push(
      { title: 'Đơn', dataIndex: 'so_don', key: 'so_don', width: 70, align: 'right' as const },
      {
        title: 'Doanh thu', dataIndex: 'doanh_thu', key: 'doanh_thu', align: 'right' as const,
        sorter: (a: CustomerCostRow, b: CustomerCostRow) => num(a.doanh_thu) - num(b.doanh_thu),
        render: money,
      },
      {
        title: <Tooltip title="Phí ship đã THU của khách">Ship thu</Tooltip>,
        dataIndex: 'ship_thu', key: 'ship_thu', align: 'right' as const, render: money,
      },
      {
        title: <Tooltip title="Phí ship đã TRẢ cho người giao hàng">Ship trả</Tooltip>,
        dataIndex: 'ship_tra', key: 'ship_tra', align: 'right' as const,
        sorter: (a: CustomerCostRow, b: CustomerCostRow) => num(a.ship_tra) - num(b.ship_tra),
        defaultSortOrder: 'descend' as const,
        render: money,
      },
      {
        title: <Tooltip title="Ship thu trừ ship trả. Số âm nghĩa là cửa hàng đang bù lỗ tiền vận chuyển.">Chênh lệch ship</Tooltip>,
        dataIndex: 'ship_chenh_lech', key: 'ship_chenh_lech', align: 'right' as const,
        sorter: (a: CustomerCostRow, b: CustomerCostRow) => num(a.ship_chenh_lech) - num(b.ship_chenh_lech),
        render: gapCell,
      },
      {
        title: <Tooltip title="Tiền nguyên liệu thực tế đã trừ khỏi kho">Giá vốn</Tooltip>,
        dataIndex: 'gia_von', key: 'gia_von', align: 'right' as const, render: money,
      },
      {
        title: <Tooltip title="Ly, hộp, túi, ống hút đã dùng">Vật tư</Tooltip>,
        dataIndex: 'vat_tu', key: 'vat_tu', align: 'right' as const, render: money,
      },
      {
        title: 'Lợi nhuận', dataIndex: 'loi_nhuan', key: 'loi_nhuan', align: 'right' as const,
        sorter: (a: CustomerCostRow, b: CustomerCostRow) => num(a.loi_nhuan) - num(b.loi_nhuan),
        render: (v: number | string) => (
          <Text strong style={{ color: num(v) >= 0 ? THEME.textDark : THEME.danger, whiteSpace: 'nowrap' }}>
            {formatVND(v)}
          </Text>
        ),
      },
    );
    return cols;
  }, [mode]);

  const tile = (label: React.ReactNode, value: string, accent: string = THEME.textDark, footer?: React.ReactNode) => (
    <div style={{
      background: THEME.bgCard, border: `1px solid ${THEME.borderLight}`, borderRadius: THEME.radiusCard,
      padding: '16px 18px', boxShadow: THEME.shadowCard, minWidth: 0, flex: '1 1 170px',
    }}>
      <div style={{ fontSize: 13, color: THEME.textSecondary, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 21, fontWeight: 700, color: accent, wordBreak: 'break-word' }}>{value}</div>
      {footer}
    </div>
  );

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <Title level={4} style={{ margin: 0 }}>
            <Space size={6}>
              Phí ship &amp; chi phí
              <Tooltip title="Theo dõi tiền trả shipper, giá vốn và vật tư — gộp theo ngày và theo từng khách hàng. Chỉ tính đơn đã hoàn thành.">
                <QuestionCircleOutlined style={{ color: THEME.textMuted, fontSize: 14 }} />
              </Tooltip>
            </Space>
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>Khách nào đang tốn tiền vận chuyển nhất</Text>
        </div>
        <Space wrap>
          <RangePicker
            value={range}
            onChange={(v) => v?.[0] && v?.[1] && setRange([v[0], v[1]])}
            format="DD/MM/YYYY"
            allowClear={false}
            presets={[
              { label: 'Hôm nay', value: [dayjs(), dayjs()] },
              { label: '7 ngày qua', value: [dayjs().subtract(6, 'day'), dayjs()] },
              { label: 'Tháng này', value: [dayjs().startOf('month'), dayjs()] },
              { label: 'Tháng trước', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
            ]}
          />
          <Button icon={<ReloadOutlined />} onClick={fetchData} loading={loading}>Tải lại</Button>
        </Space>
      </div>

      {error && (
        <Alert
          type="error" showIcon message="Không tải được số liệu"
          description={<div>{error}<div style={{ marginTop: 8 }}><Button size="small" onClick={fetchData}>Thử lại</Button></div></div>}
          style={{ marginBottom: 16 }}
        />
      )}

      <Spin spinning={loading}>
        {/* Cảnh báo lỗ vận chuyển - con số quan trọng nhất của trang này */}
        {shipGap < 0 && (
          <Alert
            type="warning"
            showIcon
            icon={<WarningOutlined />}
            style={{ marginBottom: 16 }}
            message={`Đang bù lỗ ${formatVND(Math.abs(shipGap))} tiền vận chuyển trong khoảng này`}
            description={
              <div>
                Thu của khách <Text strong>{formatVND(totals.ship_thu)}</Text> nhưng trả shipper{' '}
                <Text strong>{formatVND(totals.ship_tra)}</Text>.
                {totals.gia_von > 0 && (
                  <> Khoản này bằng <Text strong>{Math.round((totals.ship_tra / totals.gia_von) * 100)}%</Text> tổng giá vốn.</>
                )}
                <div style={{ marginTop: 6, color: THEME.textSecondary }}>
                  Sắp xếp theo cột <Text strong>Ship trả</Text> để biết nên tính phí giao hàng với khách nào trước.
                </div>
              </div>
            }
          />
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 16 }}>
          {tile('Doanh thu', money(totals.doanh_thu), THEME.primaryGreen,
            <Text type="secondary" style={{ fontSize: 12 }}>{totals.so_don} đơn hoàn thành</Text>)}
          {tile('Ship trả shipper', money(totals.ship_tra), THEME.danger,
            <Text type="secondary" style={{ fontSize: 12 }}>thu của khách {money(totals.ship_thu)}</Text>)}
          {tile(
            <Tooltip title="Ship thu trừ ship trả">Chênh lệch ship</Tooltip>,
            `${shipGap > 0 ? '+' : ''}${formatVND(shipGap)}`,
            shipGap < 0 ? THEME.danger : THEME.success,
          )}
          {tile('Giá vốn', money(totals.gia_von))}
          {tile('Vật tư đóng gói', money(totals.vat_tu))}
          {tile('Lợi nhuận', money(totals.loi_nhuan), totals.loi_nhuan >= 0 ? THEME.textDark : THEME.danger)}
        </div>

        <Card variant="borderless" style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} optionType="button" buttonStyle="solid">
              <Radio.Button value="by_customer_day">Từng khách theo ngày</Radio.Button>
              <Radio.Button value="by_customer">Gộp theo khách</Radio.Button>
              <Radio.Button value="by_day">Gộp theo ngày</Radio.Button>
            </Radio.Group>
            <Text type="secondary" style={{ fontSize: 13 }}>{rows.length} dòng</Text>
          </div>

          {rows.length === 0 && !loading ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <span>
                  Không có đơn hoàn thành nào trong khoảng này.
                  <br />
                  <Text type="secondary" style={{ fontSize: 12 }}>Thử nới rộng khoảng ngày.</Text>
                </span>
              }
            />
          ) : (
            <Table
              size="small"
              rowKey={(r, i) => `${r.date || ''}-${r.customer_name || ''}-${i}`}
              columns={columns}
              dataSource={rows}
              scroll={{ x: 'max-content' }}
              pagination={{
                pageSize: 20,
                showSizeChanger: true,
                pageSizeOptions: [20, 50, 100],
                showTotal: (t, r) => `${r[0]}–${r[1]} trên ${t} dòng`,
              }}
              // Dòng tổng ghim dưới bảng để không phải tự cộng khi lật trang.
              summary={() => (
                <Table.Summary fixed>
                  <Table.Summary.Row style={{ background: THEME.bgSubtle, fontWeight: 600 }}>
                    <Table.Summary.Cell index={0} colSpan={mode === 'by_customer_day' ? 2 : 1}>
                      Tổng khoảng đang xem
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={2} align="right">{totals.so_don}</Table.Summary.Cell>
                    <Table.Summary.Cell index={3} align="right">{money(totals.doanh_thu)}</Table.Summary.Cell>
                    <Table.Summary.Cell index={4} align="right">{money(totals.ship_thu)}</Table.Summary.Cell>
                    <Table.Summary.Cell index={5} align="right">{money(totals.ship_tra)}</Table.Summary.Cell>
                    <Table.Summary.Cell index={6} align="right">{gapCell(shipGap)}</Table.Summary.Cell>
                    <Table.Summary.Cell index={7} align="right">{money(totals.gia_von)}</Table.Summary.Cell>
                    <Table.Summary.Cell index={8} align="right">{money(totals.vat_tu)}</Table.Summary.Cell>
                    <Table.Summary.Cell index={9} align="right">{money(totals.loi_nhuan)}</Table.Summary.Cell>
                  </Table.Summary.Row>
                </Table.Summary>
              )}
            />
          )}

          <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 14, marginBottom: 0 }}>
            Cần file Excel? Vào <Text strong>Báo cáo → Phí ship &amp; chi phí</Text> để xem trước rồi tải về.
          </Paragraph>
        </Card>
      </Spin>
    </div>
  );
};

export default ShippingCost;
