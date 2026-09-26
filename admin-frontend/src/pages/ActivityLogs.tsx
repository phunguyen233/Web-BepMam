import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, Table, Typography, Select, DatePicker, Input, Space, Tag, Alert, Button, Tooltip } from 'antd';
import { ReloadOutlined, SearchOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';

import { activityLogAPI, ActivityLog } from '../api/activityLogAPI';
import { describeApiError } from '../api/axiosClient';
import { useAuth } from '../contexts/AuthContext';
import { THEME, formatVND } from '../theme';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

// Màu theo mức độ "đáng chú ý" của thao tác, để lướt mắt là thấy ngay việc nào
// cần xem kỹ. Xoá và huỷ luôn là đỏ.
const ACTION_COLOR: Record<string, string> = {
  'order.cancelled': 'error',
  'order.delete': 'error',
  'product.delete': 'error',
  'ingredient.delete': 'error',
  'staff.delete': 'error',
  'shop.regenerate_api_key': 'error',
  'order.completed': 'success',
  'order.shipping': 'processing',
  'promotion.enable': 'success',
  'promotion.disable': 'warning',
  'product.update': 'default',
  'order.update': 'default',
};

const FIELD_LABELS: Record<string, string> = {
  name: 'Tên',
  price: 'Giá bán',
  cost_price: 'Giá vốn',
  category_id: 'Danh mục',
  is_active: 'Hiển thị',
  product_code: 'Mã sản phẩm',
  total_price: 'Tổng tiền',
  actual_shipping_fee: 'Phí ship thực tế',
  stock_quantity: 'Tồn kho',
  item_count: 'Số dòng món',
  status: 'Trạng thái',
  role: 'Vai trò',
  email: 'Email',
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Chờ xác nhận',
  shipping: 'Đang giao',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
};

const isMoneyField = (field: string) => /price|fee|amount|spent/i.test(field);

const renderValue = (field: string, value: any) => {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'is_active') return value === true || value === 'true' ? 'Đang bán' : 'Đang ẩn';
  if (field === 'status' || field === 'from' || field === 'to') return STATUS_LABELS[String(value)] || String(value);
  if (isMoneyField(field)) return formatVND(value);
  return String(value);
};

// Biến khối `detail` dạng JSON thành câu tiếng Việt đọc được.
//
// Có hai hình dạng: thao tác sửa ghi { field: { from, to } }, còn lại ghi phẳng
// { key: value }. Hiển thị chung một chỗ để nhật ký không lộ ra cấu trúc dữ liệu thô.
const DetailCell: React.FC<{ log: ActivityLog }> = ({ log }) => {
  const detail = log.detail;
  if (!detail || Object.keys(detail).length === 0) return <Text type="secondary">—</Text>;

  // Đổi trạng thái đơn: { from, to, ... }
  if (detail.from !== undefined && detail.to !== undefined && !(detail.from as any)?.from) {
    return (
      <Space size={6} wrap>
        <Tag bordered={false}>{renderValue('status', detail.from)}</Tag>
        <span style={{ color: THEME.textMuted }}>→</span>
        <Tag bordered={false} color="blue">{renderValue('status', detail.to)}</Tag>
        {detail.total_price != null && (
          <Text type="secondary">{formatVND(detail.total_price)}</Text>
        )}
      </Space>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {Object.entries(detail).map(([field, value]) => {
        const label = FIELD_LABELS[field] || field;
        const isChange = value && typeof value === 'object' && 'from' in (value as any);
        if (isChange) {
          const change = value as { from: any; to: any };
          return (
            <div key={field} style={{ fontSize: 13 }}>
              <Text type="secondary">{label}: </Text>
              <Text delete type="secondary">{renderValue(field, change.from)}</Text>
              <span style={{ color: THEME.textMuted }}> → </span>
              <Text strong>{renderValue(field, change.to)}</Text>
            </div>
          );
        }
        return (
          <div key={field} style={{ fontSize: 13 }}>
            <Text type="secondary">{label}: </Text>
            <Text>{renderValue(field, value)}</Text>
          </div>
        );
      })}
    </div>
  );
};

const ActivityLogs: React.FC = () => {
  const { branchVersion } = useAuth();

  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [actionLabels, setActionLabels] = useState<Record<string, string>>({});
  const [setupRequired, setSetupRequired] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [total, setTotal] = useState(0);
  const [action, setAction] = useState<string | undefined>(undefined);
  const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [action, dateRange, debouncedSearch, branchVersion]);

  const fetchLogs = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await activityLogAPI.getPage({
        page,
        limit: pageSize,
        action,
        from: dateRange?.[0]?.format('YYYY-MM-DD'),
        to: dateRange?.[1]?.format('YYYY-MM-DD'),
        q: debouncedSearch || undefined,
      });
      setLogs(result.data);
      setTotal(result.total);
      setActionLabels(result.action_labels || {});
      setSetupRequired(result.setup_required || null);
    } catch (err: any) {
      setError(describeApiError(err, 'Không tải được nhật ký thao tác.').message);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, action, dateRange, debouncedSearch]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs, branchVersion]);

  const actionOptions = useMemo(
    () => Object.entries(actionLabels).map(([value, label]) => ({ value, label })),
    [actionLabels]
  );

  const columns = [
    {
      title: 'Thời gian',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 150,
      render: (value: string) => (
        <Tooltip title={dayjs(value).format('dddd, DD/MM/YYYY HH:mm:ss')}>
          <div style={{ lineHeight: 1.4 }}>
            <div>{dayjs(value).format('HH:mm')}</div>
            <Text type="secondary" style={{ fontSize: 12 }}>{dayjs(value).format('DD/MM/YYYY')}</Text>
          </div>
        </Tooltip>
      ),
    },
    {
      title: 'Người thực hiện',
      dataIndex: 'user_name',
      key: 'user_name',
      width: 180,
      render: (name: string | null, row: ActivityLog) => (
        <div style={{ lineHeight: 1.4 }}>
          <div>{name || 'Không rõ'}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {row.user_role === 'admin' ? 'Chủ cửa hàng' : row.user_role === 'staff' ? 'Nhân viên' : row.user_role || ''}
            {row.branch_name ? ` · ${row.branch_name}` : ''}
          </Text>
        </div>
      ),
    },
    {
      title: 'Thao tác',
      dataIndex: 'action',
      key: 'action',
      width: 200,
      render: (value: string) => (
        <Tag color={ACTION_COLOR[value] || 'default'} bordered={false}>
          {actionLabels[value] || value}
        </Tag>
      ),
    },
    {
      title: 'Đối tượng',
      dataIndex: 'entity_label',
      key: 'entity_label',
      width: 180,
      render: (label: string | null, row: ActivityLog) => (
        <Text strong>{label || (row.entity_id ? `#${row.entity_id}` : '—')}</Text>
      ),
    },
    {
      title: 'Thay đổi',
      key: 'detail',
      render: (_: any, row: ActivityLog) => <DetailCell log={row} />,
    },
  ];

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <Title level={4} style={{ margin: 0 }}>
            <Space size={6}>
              Nhật ký thao tác
              <Tooltip title="Ghi lại các thao tác làm thay đổi dữ liệu quan trọng: hủy/xóa đơn, sửa giá sản phẩm, xóa nguyên liệu, bật tắt khuyến mại, xóa nhân viên, tạo lại API key. Chỉ chủ cửa hàng xem được.">
                <QuestionCircleOutlined style={{ color: THEME.textMuted, fontSize: 14 }} />
              </Tooltip>
            </Space>
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>Ai đã làm gì, lúc nào</Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={fetchLogs} loading={loading}>Tải lại</Button>
      </div>

      {setupRequired && (
        <Alert
          type="warning"
          showIcon
          message="Chưa bật nhật ký thao tác"
          description={
            <div>
              {setupRequired}
              <div style={{ marginTop: 6, color: THEME.textSecondary }}>
                Sau khi chạy, mọi thao tác phát sinh từ lúc đó trở đi sẽ được ghi lại. Các thao tác
                đã xảy ra trước đó không thể khôi phục.
              </div>
            </div>
          }
          style={{ marginBottom: 16 }}
        />
      )}

      {error && (
        <Alert
          type="error"
          showIcon
          message="Không tải được nhật ký"
          description={
            <div>
              {error}
              <div style={{ marginTop: 8 }}><Button size="small" onClick={fetchLogs}>Thử lại</Button></div>
            </div>
          }
          style={{ marginBottom: 16 }}
        />
      )}

      <Card variant="borderless" style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle }}>
        <Space wrap style={{ marginBottom: 16 }}>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã đơn, tên sản phẩm, tên người làm"
            prefix={<SearchOutlined style={{ color: THEME.textMuted }} />}
            allowClear
            style={{ width: 300 }}
          />
          <Select
            value={action}
            onChange={setAction}
            options={actionOptions}
            placeholder="Tất cả thao tác"
            allowClear
            style={{ width: 240 }}
          />
          <RangePicker
            value={dateRange as any}
            onChange={(values) => setDateRange(values as [Dayjs | null, Dayjs | null] | null)}
            format="DD/MM/YYYY"
            allowClear
          />
        </Space>

        <Table
          columns={columns}
          dataSource={logs}
          rowKey="id"
          loading={loading}
          size="small"
          scroll={{ x: 'max-content' }}
          locale={{
            emptyText: setupRequired
              ? 'Chưa bật nhật ký thao tác.'
              : (action || dateRange || debouncedSearch)
                ? 'Không có thao tác nào khớp bộ lọc. Thử nới rộng khoảng ngày hoặc bỏ bớt điều kiện.'
                : 'Chưa ghi nhận thao tác nào.',
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: [50, 100],
            showTotal: (t, range) => `${range[0]}–${range[1]} trên tổng ${t} thao tác`,
            onChange: (nextPage, nextSize) => {
              setPage(nextPage);
              if (nextSize !== pageSize) setPageSize(nextSize);
            },
          }}
        />
      </Card>
    </div>
  );
};

export default ActivityLogs;
