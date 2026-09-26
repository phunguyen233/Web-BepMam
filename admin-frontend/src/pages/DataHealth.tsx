import React, { useCallback, useEffect, useState } from 'react';
import { Card, Table, Typography, Alert, Button, Tag, Space, Spin, Empty, Tooltip } from 'antd';
import { ReloadOutlined, WarningOutlined, CheckCircleOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';

import { reportAPI, DataHealth as DataHealthPayload } from '../api/reportAPI';
import { describeApiError } from '../api/axiosClient';
import { useAuth } from '../contexts/AuthContext';
import { THEME, formatVND } from '../theme';

const { Title, Text, Paragraph } = Typography;

// Trang soát những chỗ khiến SỐ LIỆU BỊ SAI mà hệ thống vẫn chạy bình thường.
//
// Khác với cảnh báo vận hành ở trang chủ (đơn chờ lâu, nguyên liệu sắp hết) -
// đó là việc cần làm hôm nay. Ở đây là những lỗi âm thầm: doanh thu và lợi nhuận
// vẫn in ra một con số trông hợp lý, nhưng con số đó không đúng, và không có cách
// nào nhận ra nếu không đi soát.

const DataHealth: React.FC = () => {
  const { branchVersion } = useAuth();
  const [data, setData] = useState<DataHealthPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setData(await reportAPI.getDataHealth());
    } catch (err: any) {
      setError(describeApiError(err, 'Không tải được kết quả kiểm tra.').message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, branchVersion]);

  const missingRecipe = data?.missing_recipe ?? [];
  const zeroPrice = data?.zero_avg_price ?? [];
  const missingShipping = data?.missing_shipping_fee ?? [];
  const zeroCost = data?.zero_cost_orders;
  const allClear = (data?.total_issues ?? 0) === 0;

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div>
          <Title level={4} style={{ margin: 0 }}>
            <Space size={6}>
              Kiểm tra số liệu
              <Tooltip title="Tìm những chỗ làm doanh thu, lợi nhuận và tồn kho bị sai mà hệ thống không báo lỗi.">
                <QuestionCircleOutlined style={{ color: THEME.textMuted, fontSize: 14 }} />
              </Tooltip>
            </Space>
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>
            Những lỗi âm thầm khiến báo cáo ra số không đúng
          </Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={fetchData} loading={loading}>Kiểm tra lại</Button>
      </div>

      {error && (
        <Alert
          type="error" showIcon message="Không tải được kết quả"
          description={<div>{error}<div style={{ marginTop: 8 }}><Button size="small" onClick={fetchData}>Thử lại</Button></div></div>}
          style={{ marginBottom: 16 }}
        />
      )}

      <Spin spinning={loading}>
        {allClear && !loading && (
          <Alert
            type="success" showIcon icon={<CheckCircleOutlined />}
            message="Số liệu đang sạch"
            description="Không tìm thấy vấn đề nào ảnh hưởng tới độ chính xác của doanh thu, lợi nhuận hay tồn kho."
            style={{ marginBottom: 16 }}
          />
        )}

        {/* 1. Nghiêm trọng nhất: bán món chưa có công thức */}
        {missingRecipe.length > 0 && (
          <Card
            variant="borderless"
            style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 16 }}
            title={
              <Space size={8}>
                <WarningOutlined style={{ color: THEME.danger }} />
                <span style={{ fontSize: 15, fontWeight: 600 }}>Món đang bán nhưng chưa có công thức</span>
                <Tag color="error" bordered={false}>{missingRecipe.length}</Tag>
              </Space>
            }
            extra={<Link to="/recipes">Đi khai báo công thức</Link>}
          >
            <Paragraph type="secondary" style={{ marginTop: -4 }}>
              Bán những món này thì <Text strong>kho không bị trừ</Text> và <Text strong>giá vốn ghi bằng 0</Text>,
              nên lợi nhuận hiện lên cao hơn thực tế. Đây là nguyên nhân phổ biến nhất khiến
              báo cáo sai mà không ai phát hiện.
            </Paragraph>
            <Table
              size="small"
              rowKey="id"
              pagination={missingRecipe.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
              scroll={{ x: 'max-content' }}
              dataSource={missingRecipe}
              columns={[
                { title: 'Sản phẩm', dataIndex: 'product_name', key: 'product_name' },
                { title: 'Biến thể', dataIndex: 'variant_name', key: 'variant_name' },
                { title: 'Giá bán', dataIndex: 'price', key: 'price', render: (v: number) => formatVND(v) },
                {
                  title: 'Đã bán 30 ngày',
                  dataIndex: 'sold_30d',
                  key: 'sold_30d',
                  sorter: (a: any, b: any) => a.sold_30d - b.sold_30d,
                  defaultSortOrder: 'descend' as const,
                  render: (n: number) => n > 0
                    ? <Tag color="error" bordered={false}>{n} món — đang ảnh hưởng số liệu</Tag>
                    : <Text type="secondary">chưa bán</Text>,
                },
              ]}
            />
          </Card>
        )}

        {/* 2. Nguyên liệu có nhập kho nhưng giá trung bình vẫn 0 */}
        {zeroPrice.length > 0 && (
          <Card
            variant="borderless"
            style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 16 }}
            title={
              <Space size={8}>
                <WarningOutlined style={{ color: THEME.warning }} />
                <span style={{ fontSize: 15, fontWeight: 600 }}>Nguyên liệu đã nhập nhưng giá trung bình bằng 0</span>
                <Tag color="warning" bordered={false}>{zeroPrice.length}</Tag>
              </Space>
            }
            extra={<Link to="/inventory">Xem phiếu nhập</Link>}
          >
            <Paragraph type="secondary" style={{ marginTop: -4 }}>
              Đã có phiếu nhập nhưng giá nhập ghi là 0, nên mọi món dùng nguyên liệu này đều bị
              tính thiếu giá vốn. Hãy mở phiếu nhập và điền đúng giá.
            </Paragraph>
            <Table
              size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }}
              dataSource={zeroPrice}
              columns={[
                { title: 'Nguyên liệu', dataIndex: 'name', key: 'name' },
                { title: 'Tồn kho', dataIndex: 'stock_quantity', key: 'stock_quantity' },
              ]}
            />
          </Card>
        )}

        {/* 3. Đơn hoàn thành thiếu phí ship thực tế */}
        {missingShipping.length > 0 && (
          <Card
            variant="borderless"
            style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 16 }}
            title={
              <Space size={8}>
                <WarningOutlined style={{ color: THEME.warning }} />
                <span style={{ fontSize: 15, fontWeight: 600 }}>Đơn đã thu phí ship nhưng chưa ghi tiền trả shipper</span>
                <Tag color="warning" bordered={false}>{missingShipping.length}</Tag>
              </Space>
            }
            extra={<Link to="/orders">Xem đơn hàng</Link>}
          >
            <Paragraph type="secondary" style={{ marginTop: -4 }}>
              Khi hoàn thành đơn mà bỏ trống ô phí giao hàng thực tế, hệ thống coi như bằng 0,
              nên lợi nhuận của đơn đó cao hơn thực tế đúng bằng số tiền đã trả cho shipper.
            </Paragraph>
            <Table
              size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }}
              dataSource={missingShipping}
              columns={[
                { title: 'Mã đơn', dataIndex: 'order_code', key: 'order_code' },
                { title: 'Ngày', dataIndex: 'created_at', key: 'created_at', render: (v: string) => dayjs(v).format('DD/MM/YYYY') },
                { title: 'Tổng tiền', dataIndex: 'total_price', key: 'total_price', render: (v: number) => formatVND(v) },
                { title: 'Phí ship đã thu khách', dataIndex: 'shipping_fee', key: 'shipping_fee', render: (v: number) => formatVND(v) },
              ]}
            />
          </Card>
        )}

        {/* 4. Đơn vị trong công thức không khớp đơn vị nguyên liệu */}
        {(data?.unit_mismatch?.length ?? 0) > 0 && (
          <Card
            variant="borderless"
            style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 16 }}
            title={
              <Space size={8}>
                <WarningOutlined style={{ color: THEME.danger }} />
                <span style={{ fontSize: 15, fontWeight: 600 }}>Đơn vị trong công thức không quy đổi được</span>
                <Tag color="error" bordered={false}>{data!.unit_mismatch.length}</Tag>
              </Space>
            }
            extra={<Link to="/recipes">Sửa công thức</Link>}
          >
            <Paragraph type="secondary" style={{ marginTop: -4 }}>
              Công thức ghi định lượng bằng một đơn vị, nhưng nguyên liệu lại quản lý bằng đơn vị khác
              và hai đơn vị này <Text strong>không quy đổi cho nhau được</Text> (ví dụ "quả" với "gam").
              Hệ thống không tính nổi cần bao nhiêu, nên báo <Text strong>hết nguyên liệu</Text> dù
              trong kho còn đầy — món đó không bán được cho tới khi sửa.
            </Paragraph>
            <Table
              size="small" rowKey="ingredient_name" pagination={false} scroll={{ x: 'max-content' }}
              dataSource={data!.unit_mismatch}
              columns={[
                { title: 'Nguyên liệu', dataIndex: 'ingredient_name', key: 'ingredient_name', render: (v: string) => <Text strong>{v}</Text> },
                {
                  title: 'Số món không bán được',
                  dataIndex: 'blocked_count',
                  key: 'blocked_count',
                  render: (n: number) => <Tag color="error" bordered={false}>{n} món</Tag>,
                },
                {
                  title: 'Gồm những món',
                  dataIndex: 'blocked_variants',
                  key: 'blocked_variants',
                  render: (list: string[]) => (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {list.slice(0, 3).join(' · ')}{list.length > 3 ? ` …và ${list.length - 3} món khác` : ''}
                    </Text>
                  ),
                },
              ]}
            />
          </Card>
        )}

        {/* 5. Tóm tắt ảnh hưởng */}
        {zeroCost && zeroCost.n > 0 && (
          <Alert
            type="info"
            showIcon
            message={`${zeroCost.n} đơn đã chốt có giá vốn bằng 0`}
            description={
              <div>
                Tổng doanh thu của các đơn này là <Text strong>{formatVND(zeroCost.doanh_thu)}</Text>.
                Lợi nhuận báo cáo cho phần này đang bằng đúng doanh thu, tức là <Text strong>cao hơn thực tế</Text>.
                <div style={{ marginTop: 8, color: THEME.textSecondary }}>
                  Khai báo công thức cho các món ở trên sẽ khiến những đơn <Text strong>từ nay về sau</Text> tính
                  đúng. Các đơn đã chốt trước đó giữ nguyên giá vốn đã khóa — đó là chủ ý, để số liệu lịch sử
                  không tự thay đổi sau lưng.
                </div>
              </div>
            }
          />
        )}

        {!loading && !allClear && missingRecipe.length === 0 && zeroPrice.length === 0 && missingShipping.length === 0 && (data?.unit_mismatch?.length ?? 0) === 0 && (
          <Empty description="Không có vấn đề nào" />
        )}
      </Spin>
    </div>
  );
};

export default DataHealth;
