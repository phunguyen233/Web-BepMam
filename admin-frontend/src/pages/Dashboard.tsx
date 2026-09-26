import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Row, Col, Card, Select, Table, Tag, Typography, Space, Progress, Avatar, Spin, Input, Badge, Modal, Tooltip, Alert, Button, Empty, message, notification } from 'antd';
import {
  ShoppingOutlined,
  ContainerOutlined,
  DollarCircleOutlined,
  TagOutlined,
  SearchOutlined,
  BellOutlined,
  QuestionCircleOutlined,
  UserOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import dayjs from 'dayjs';

import { reportAPI, DashboardSummary } from '../api/reportAPI';
import { describeApiError } from '../api/axiosClient';
import { useAuth } from '../contexts/AuthContext';
import useCurrentUser from '../hooks/useCurrentUser';
import { THEME, formatVND, formatCompactVND } from '../theme';
import { getPushStatus, subscribeToPush, unsubscribeFromPush } from '../utils/pushNotifications';

const { Title, Text } = Typography;
const { Option } = Select;

type NotificationItem = {
  id: string | number;
  title: string;
  description: string;
  time: string;
  orderCode?: string;
};

const apiHost = (process.env.REACT_APP_API_URL || 'https://bepmam-backend.onrender.com').replace(/\/api\/?$/, '');

const num = (value: number | string | null | undefined) => Number(value ?? 0);

const STATUS_DISPLAY: Record<string, { text: string; color: string }> = {
  pending: { text: 'Chờ xác nhận', color: 'warning' },
  shipping: { text: 'Đang giao', color: 'processing' },
  completed: { text: 'Hoàn thành', color: 'success' },
  cancelled: { text: 'Đã hủy', color: 'error' },
};

const Dashboard: React.FC = () => {
  const { branchVersion } = useAuth();

  const { isStaff } = useCurrentUser();

  const [timeFilter, setTimeFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState<string>('');
  // Giá trị tìm kiếm đã "hãm" lại - nếu gọi API theo từng phím gõ thì mỗi lần
  // tìm một mã đơn là hàng chục lượt truy vấn vô ích.
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');

  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);
  const socketRef = useRef<Socket | null>(null);

  // Thông báo đẩy: báo được cả khi đã đóng tab, khác với socket ở trên vốn chỉ
  // sống khi trang đang mở.
  const [pushStatus, setPushStatus] = useState<'unsupported' | 'denied' | 'subscribed' | 'available'>('available');
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    getPushStatus().then(setPushStatus);
  }, []);

  const togglePush = async () => {
    setPushBusy(true);
    try {
      if (pushStatus === 'subscribed') {
        await unsubscribeFromPush();
        setPushStatus('available');
        message.info('Đã tắt thông báo đơn mới trên thiết bị này.');
      } else {
        const result = await subscribeToPush();
        if (result.ok) {
          setPushStatus('subscribed');
          message.success('Đã bật. Từ giờ bạn sẽ nhận thông báo đơn mới kể cả khi đóng trang này.');
        } else {
          message.warning(result.reason, 8);
          setPushStatus(await getPushStatus());
        }
      }
    } finally {
      setPushBusy(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchText.trim()), 400);
    return () => clearTimeout(timer);
  }, [searchText]);

  // Toàn bộ số liệu trang chủ về trong MỘT lượt gọi, đã được database tính sẵn.
  //
  // Bản cũ gọi 4 API (đơn hàng, sản phẩm, nguyên liệu, khách hàng), tải hết dữ
  // liệu thô về rồi cộng bằng JavaScript ngay trong trình duyệt. Với vài nghìn
  // đơn thì vừa tốn vài megabyte đường truyền vừa làm đơ tab.
  const fetchSummary = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await reportAPI.getDashboardSummary({
        period: timeFilter,
        q: debouncedSearch || undefined,
      });
      setData(result);
    } catch (err: any) {
      setError(describeApiError(err, 'Không tải được số liệu trang chủ.').message);
    } finally {
      setLoading(false);
    }
  }, [timeFilter, debouncedSearch]);

  useEffect(() => {
    fetchSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeFilter, debouncedSearch, branchVersion]);

  const addNotification = useCallback((payload: any) => {
    const rawOrderCode = payload?.order_code || payload?.order?.order_code || payload?.id || payload?.order?.id || 'chưa rõ';
    const orderId = payload?.id || payload?.order?.id || rawOrderCode;
    const orderNumberMatch = String(rawOrderCode).match(/DH(\d+)/i);
    const spokenOrderNumber = orderNumberMatch ? orderNumberMatch[1] : orderId;
    const displayOrderCode = String(rawOrderCode).startsWith('DH') ? `#${rawOrderCode}` : `#${orderId}`;

    setNotifications((prev) => [{
      id: `${Date.now()}-${orderId}`,
      title: 'Đơn hàng mới',
      description: `Mã đơn ${displayOrderCode} vừa được tạo.`,
      time: dayjs().format('HH:mm DD/MM/YYYY'),
      orderCode: displayOrderCode,
    }, ...prev].slice(0, 10));
    setUnreadCount((prev) => prev + 1);

    notification.success({ message: 'Đơn hàng mới', description: `Mã đơn ${displayOrderCode}` });

    if ('speechSynthesis' in window) {
      const speech = new SpeechSynthesisUtterance(`Bạn có đơn hàng mới mã số ${spokenOrderNumber}`);
      speech.lang = 'vi-VN';
      window.speechSynthesis.speak(speech);
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('Đơn hàng mới', { body: `Mã đơn ${orderId} vừa được tạo.` });
    } else if ('Notification' in window && Notification.permission !== 'denied') {
      Notification.requestPermission();
    }
  }, []);

  useEffect(() => {
    const socket = io(apiHost, { transports: ['websocket'] });
    socketRef.current = socket;

    socket.on('new-order', addNotification);
    // Trạng thái kết nối THẬT. Dải băng dưới chân trang trước đây luôn hiện chữ
    // xanh "Hệ thống trực tuyến" kể cả khi rớt mạng - báo sai còn tệ hơn không báo.
    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));
    socket.on('connect_error', () => setSocketConnected(false));

    return () => {
      socket.off('new-order');
      socket.off('connect');
      socket.off('disconnect');
      socket.off('connect_error');
      socket.disconnect();
      socketRef.current = null;
    };
  }, [addNotification]);

  // Khi có đơn mới thì số liệu trên trang đã cũ - tải lại để chủ quán không phải
  // tự bấm F5 mỗi lần nghe tiếng thông báo.
  useEffect(() => {
    if (unreadCount === 0) return;
    fetchSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unreadCount]);

  const counts = data?.counts;
  const orders = data?.orders;
  const alerts = data?.alerts;
  const stalePending = alerts?.stale_pending ?? [];
  const lowStockAlerts = alerts?.low_stock ?? [];
  const revenue = num(orders?.revenue);
  const profit = num(orders?.profit);
  const isFiltered = timeFilter !== 'all' || !!debouncedSearch;

  // Biểu đồ đường: server đã trả đủ 7 ngày (kể cả ngày doanh thu 0), nên chỉ việc
  // quy đổi sang toạ độ. Không còn phải tự dựng danh sách ngày rồi gom bằng
  // toISOString() - cách cũ gom theo ngày UTC nên đơn 0h-7h sáng bị tính lùi 1 ngày.
  const chart = useMemo(() => {
    const rows = data?.revenue_chart ?? [];
    if (rows.length === 0) return { points: [], max: 0 };
    const max = Math.max(...rows.map((r) => num(r.revenue)), 100000);
    const step = rows.length > 1 ? 720 / (rows.length - 1) : 0;
    return {
      max,
      points: rows.map((row, index) => ({
        label: dayjs(row.date).format('D/M'),
        value: num(row.revenue),
        x: 50 + index * step,
        y: 220 - (num(row.revenue) / max) * 200,
      })),
    };
  }, [data]);

  const smoothCurve = (points: { x: number; y: number }[]) => {
    if (points.length === 0) return '';
    let path = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      const cpX = (prev.x + curr.x) / 2;
      path += ` C ${cpX} ${prev.y}, ${cpX} ${curr.y}, ${curr.x} ${curr.y}`;
    }
    return path;
  };

  const orderColumns = [
    {
      title: 'Mã đơn',
      dataIndex: 'order_code',
      key: 'order_code',
      render: (code: string, record: any) => (
        <Text strong style={{ color: THEME.textStrong }}>{code || `#${record.id}`}</Text>
      ),
    },
    { title: 'Khách hàng', dataIndex: 'customer_name', key: 'customer_name' },
    {
      title: 'Tổng tiền',
      dataIndex: 'total_price',
      key: 'total_price',
      render: (value: any) => formatVND(value),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => {
        const display = STATUS_DISPLAY[status] || STATUS_DISPLAY.pending;
        return <Tag bordered={false} color={display.color} style={{ fontWeight: 500 }}>{display.text}</Tag>;
      },
    },
  ];

  const statCard = (
    icon: React.ReactNode,
    label: React.ReactNode,
    value: string,
    footer?: React.ReactNode
  ) => (
    <Card variant="borderless" style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, height: '100%' }}>
      <Space size={12} align="start">
        <div style={{
          width: 42, height: 42, borderRadius: '50%', flexShrink: 0, backgroundColor: THEME.lightGreenBg,
          display: 'flex', justifyContent: 'center', alignItems: 'center',
        }}>
          {icon}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, color: THEME.textSecondary, marginBottom: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
            {label}
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: THEME.textDark, wordBreak: 'break-word' }}>{value}</div>
          {footer}
        </div>
      </Space>
    </Card>
  );

  return (
    <div style={{ padding: '0 4px 24px' }}>
      {/* Thanh tiêu đề + bộ lọc */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', rowGap: 12, justifyContent: 'space-between', alignItems: 'center',
        padding: '4px 0 14px', borderBottom: `1px solid ${THEME.borderLight}`, marginBottom: 20,
      }}>
        <Title level={4} style={{ color: THEME.textDark, margin: 0, fontWeight: 600, fontSize: 18 }}>
          Bảng điều khiển
        </Title>
        <Space wrap size={12}>
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Tìm mã đơn hoặc tên khách"
            prefix={<SearchOutlined style={{ color: THEME.textMuted }} />}
            allowClear
            style={{ width: 230 }}
            size="small"
          />
          <Tooltip title="Thông báo đơn hàng mới">
            <div style={{ cursor: 'pointer', display: 'flex' }} onClick={() => { setModalVisible(true); setUnreadCount(0); }}>
              <Badge count={unreadCount} size="small">
                <BellOutlined style={{ fontSize: 18, color: THEME.textDark }} />
              </Badge>
            </div>
          </Tooltip>
          {pushStatus !== 'unsupported' && (
            <Tooltip
              title={
                pushStatus === 'subscribed'
                  ? 'Đang bật. Bấm để tắt thông báo đơn mới trên thiết bị này.'
                  : pushStatus === 'denied'
                    ? 'Trình duyệt đang chặn thông báo cho trang này. Hãy mở cài đặt quyền của trình duyệt để cho phép.'
                    : 'Bật để nhận thông báo đơn mới ngay cả khi đã đóng trang này.'
              }
            >
              <Button
                size="small"
                icon={<BellOutlined />}
                type={pushStatus === 'subscribed' ? 'primary' : 'default'}
                loading={pushBusy}
                disabled={pushStatus === 'denied'}
                onClick={togglePush}
              >
                {pushStatus === 'subscribed' ? 'Đang báo' : 'Báo đơn mới'}
              </Button>
            </Tooltip>
          )}
          <Select value={timeFilter} onChange={setTimeFilter} style={{ width: 150 }} size="small">
            <Option value="all">Toàn thời gian</Option>
            <Option value="today">Hôm nay</Option>
            <Option value="this_week">Tuần này</Option>
            <Option value="this_month">Tháng này</Option>
          </Select>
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
                <Button size="small" onClick={fetchSummary}>Thử lại</Button>
              </div>
            </div>
          }
          style={{ marginBottom: 20 }}
        />
      )}

      {/* Việc cần xử lý ngay - đặt trên cùng vì đây là thứ mở trang chủ ra là
          phải thấy, trước cả các con số tổng kết. */}
      {stalePending.length > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={`${stalePending.length} đơn đang chờ xác nhận quá ${alerts?.stale_pending_minutes ?? 30} phút`}
          description={
            <div>
              <div style={{ marginBottom: 6 }}>
                Khách đã đặt nhưng chưa ai bấm "Xác nhận xử lý". Đơn chờ càng lâu thì khả năng
                khách hủy càng cao.
              </div>
              <div style={{ color: THEME.textSecondary, fontSize: 13 }}>
                Lâu nhất: {stalePending.slice(0, 3).map((order) =>
                  `${order.order_code || `#${order.id}`} (${order.waiting_minutes} phút)`
                ).join(' · ')}
              </div>
            </div>
          }
          action={<Link to="/orders"><Button size="small">Xử lý đơn</Button></Link>}
        />
      )}

      {lowStockAlerts.length > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 20 }}
          message={`${lowStockAlerts.length} nguyên liệu đã chạm ngưỡng cảnh báo`}
          description={
            <div style={{ color: THEME.textSecondary, fontSize: 13 }}>
              {lowStockAlerts.slice(0, 4).map((item) =>
                `${item.ingredient_name} (còn ${item.stock}${item.unit ? ` ${item.unit}` : ''})`
              ).join(' · ')}
              {lowStockAlerts.length > 4 && ` và ${lowStockAlerts.length - 4} loại khác`}
            </div>
          }
          action={<Link to="/inventory"><Button size="small">Đi nhập kho</Button></Link>}
        />
      )}

      <Spin spinning={loading}>
        {/* Bốn thẻ số liệu chính */}
        <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
          <Col xs={24} sm={12} lg={6}>
            {statCard(
              <ShoppingOutlined style={{ fontSize: 18, color: THEME.primaryGreen }} />,
              'Tổng sản phẩm',
              String(counts?.total_products ?? 0)
            )}
          </Col>
          <Col xs={24} sm={12} lg={6}>
            {statCard(
              <ContainerOutlined style={{ fontSize: 18, color: THEME.primaryGreen }} />,
              <>
                Đơn hàng {isFiltered && '(đã lọc)'}
                <Tooltip title="Tổng số đơn trong khoảng thời gian đang chọn, gồm mọi trạng thái.">
                  <QuestionCircleOutlined style={{ color: '#cbd5e1', fontSize: 12 }} />
                </Tooltip>
              </>,
              String(orders?.total ?? 0),
              (orders?.pending ?? 0) > 0 ? (
                <div style={{ fontSize: 11, color: THEME.warning, marginTop: 2 }}>
                  {orders?.pending} đơn đang chờ xác nhận
                </div>
              ) : undefined
            )}
          </Col>
          <Col xs={24} sm={12} lg={6}>
            {statCard(
              <DollarCircleOutlined style={{ fontSize: 18, color: THEME.primaryGreen }} />,
              isStaff ? 'Đơn đã xử lý' : (
                <>
                  Doanh thu {isFiltered && '(đã lọc)'}
                  <Tooltip title="Chỉ cộng các đơn ĐÃ HOÀN THÀNH. Đơn đang chờ và đơn đã hủy không được tính.">
                    <QuestionCircleOutlined style={{ color: '#cbd5e1', fontSize: 12 }} />
                  </Tooltip>
                </>
              ),
              isStaff ? String(orders?.total ?? 0) : formatVND(revenue)
            )}
          </Col>
          <Col xs={24} sm={12} lg={6}>
            {statCard(
              <TagOutlined style={{ fontSize: 18, color: THEME.primaryGreen }} />,
              isStaff ? 'Nguyên liệu cần nhập' : (
                <>
                  Lợi nhuận {isFiltered && '(đã lọc)'}
                  <Tooltip title="Doanh thu trừ giá vốn nguyên liệu (chốt lúc trừ kho), vật tư đóng gói và phí giao hàng thực tế.">
                    <QuestionCircleOutlined style={{ color: '#cbd5e1', fontSize: 12 }} />
                  </Tooltip>
                </>
              ),
              isStaff ? String(counts?.low_stock ?? 0) : formatVND(profit),
              !isStaff && revenue > 0 ? (
                <div style={{ fontSize: 11, color: THEME.textSecondary, marginTop: 2 }}>
                  Biên lợi nhuận{' '}
                  <Text strong style={{ color: profit >= 0 ? THEME.primaryGreen : THEME.danger, fontSize: 11 }}>
                    {((profit / revenue) * 100).toFixed(1)}%
                  </Text>
                </div>
              ) : undefined
            )}
          </Col>
        </Row>

        <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
          {!isStaff && (
            <Col xs={24} xl={16}>
              <Card
                variant="borderless"
                style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle }}
                title={
                  <Space size={6}>
                    <span style={{ fontSize: 15, fontWeight: 600, color: THEME.textDark }}>Doanh thu 7 ngày qua</span>
                    <Tooltip title="Chỉ tính đơn đã hoàn thành, gom theo ngày ở giờ Việt Nam.">
                      <QuestionCircleOutlined style={{ color: '#cbd5e1', fontSize: 13 }} />
                    </Tooltip>
                  </Space>
                }
                extra={<Link to="/daily-revenue">Xem chi tiết từng ngày</Link>}
              >
                <div style={{ width: '100%', height: 240 }}>
                  <svg width="100%" height="100%" viewBox="0 0 800 240" preserveAspectRatio="none" style={{ overflow: 'visible' }}>
                    <defs>
                      <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={THEME.primaryGreen} stopOpacity="0.15" />
                        <stop offset="100%" stopColor={THEME.primaryGreen} stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    {[20, 70, 120, 170].map((y) => (
                      <line key={y} x1="45" y1={y} x2="780" y2={y} stroke={THEME.borderLight} strokeDasharray="3" />
                    ))}
                    <line x1="45" y1="220" x2="780" y2="220" stroke="#cbd5e1" strokeWidth="1" />
                    {[1, 0.75, 0.5, 0.25, 0].map((ratio, i) => (
                      <text key={ratio} x="35" y={24 + i * 50} fill={THEME.textMuted} fontSize="11" textAnchor="end">
                        {formatCompactVND(chart.max * ratio)}
                      </text>
                    ))}
                    {chart.points.length > 0 && (
                      <>
                        <path
                          d={`${smoothCurve(chart.points)} L ${chart.points[chart.points.length - 1].x} 220 L ${chart.points[0].x} 220 Z`}
                          fill="url(#chartGradient)"
                        />
                        <path d={smoothCurve(chart.points)} fill="none" stroke={THEME.primaryGreen} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                        {chart.points.map((point) => (
                          <circle key={point.x} cx={point.x} cy={point.y} r="5" fill={THEME.primaryGreen} stroke="#fff" strokeWidth="2" />
                        ))}
                        {chart.points.map((point) => (
                          <text key={`l-${point.x}`} x={point.x} y="238" fill={THEME.textMuted} fontSize="11" textAnchor="middle">
                            {point.label}
                          </text>
                        ))}
                      </>
                    )}
                  </svg>
                </div>
              </Card>
            </Col>
          )}

          <Col xs={24} xl={isStaff ? 24 : 8}>
            <Card
              variant="borderless"
              style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, height: '100%' }}
              title={<span style={{ fontSize: 15, fontWeight: 600, color: THEME.textDark }}>Tổng quan cửa hàng</span>}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <Space size={12}>
                    <Avatar size="large" icon={<ShoppingOutlined />} style={{ backgroundColor: THEME.infoBg, color: THEME.info }} />
                    <div>
                      <div style={{ fontSize: 12, color: THEME.textSecondary }}>Nguyên liệu đang quản lý</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: THEME.textDark }}>{counts?.total_ingredients ?? 0} loại</div>
                    </div>
                  </Space>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 14, borderTop: `1px solid ${THEME.borderLight}` }}>
                  <Space size={12}>
                    <Avatar size="large" icon={<UserOutlined />} style={{ backgroundColor: THEME.purpleBg, color: THEME.purple }} />
                    <div>
                      <div style={{ fontSize: 12, color: THEME.textSecondary }}>Khách hàng</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: THEME.textDark }}>
                        {counts?.total_customers ?? 0} khách
                        {(counts?.new_customers ?? 0) > 0 && (
                          <Text style={{ color: THEME.primaryGreen, fontSize: 13, marginLeft: 6 }}>
                            +{counts?.new_customers} trong 7 ngày
                          </Text>
                        )}
                      </div>
                    </div>
                  </Space>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 14, borderTop: `1px solid ${THEME.borderLight}` }}>
                  <Space size={12}>
                    <Avatar size="large" icon={<TagOutlined />} style={{ backgroundColor: THEME.warningBg, color: THEME.warning }} />
                    <div>
                      <div style={{ fontSize: 12, color: THEME.textSecondary }}>Nguyên liệu sắp hết</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: (counts?.low_stock ?? 0) > 0 ? THEME.danger : THEME.textDark }}>
                        {counts?.low_stock ?? 0} loại cần nhập
                      </div>
                    </div>
                  </Space>
                  {/* Vòng tròn duy nhất còn lại vì nó đo một thứ có thật: tỉ lệ
                      nguyên liệu dưới ngưỡng. Ba vòng tròn cũ bên cạnh là
                      `totalOrders>0?100:0`, `totalIngredients*10` và
                      `totalCustomers*5` - những con số trang trí không đo gì cả. */}
                  <Tooltip title="Tỉ lệ nguyên liệu đang ở dưới ngưỡng cảnh báo trên tổng số nguyên liệu.">
                    <Progress
                      type="circle"
                      percent={counts?.total_ingredients ? Math.round(((counts?.low_stock ?? 0) / counts.total_ingredients) * 100) : 0}
                      size={42}
                      strokeColor={THEME.danger}
                      strokeWidth={9}
                    />
                  </Tooltip>
                </div>

                {(counts?.low_stock ?? 0) > 0 && (
                  <Link to="/inventory">
                    <Button block>Đi nhập kho</Button>
                  </Link>
                )}
              </div>
            </Card>
          </Col>
        </Row>

        <Row gutter={[16, 16]}>
          <Col xs={24} lg={14}>
            <Card
              variant="borderless"
              style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle }}
              title={<span style={{ fontSize: 14, fontWeight: 600 }}>Đơn hàng mới nhất {isFiltered && '(đã lọc)'}</span>}
              extra={<Link to="/orders">Xem tất cả</Link>}
            >
              <Table
                columns={orderColumns}
                dataSource={data?.recent_orders ?? []}
                rowKey="id"
                pagination={false}
                size="small"
                scroll={{ x: 'max-content' }}
                locale={{ emptyText: debouncedSearch ? 'Không có đơn nào khớp với từ khoá tìm kiếm' : 'Chưa có đơn hàng nào' }}
              />
            </Card>
          </Col>

          <Col xs={24} lg={10}>
            <Card
              variant="borderless"
              style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, height: '100%' }}
              title={<span style={{ fontSize: 14, fontWeight: 600 }}>Sản phẩm bán chạy</span>}
            >
              {(data?.best_sellers?.length ?? 0) === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa ghi nhận món nào bán ra" />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {data!.best_sellers.map((item) => {
                    // Thanh tỉ lệ so với chính món bán chạy nhất. Bản cũ chia cho
                    // 50 - một con số gõ cứng, nên quán bán 300 ly/ngày thì thanh
                    // nào cũng đầy kịch, còn quán nhỏ thì thanh nào cũng trống.
                    const top = data!.best_sellers[0].sold_count || 1;
                    return (
                      <div key={item.name} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <img
                          src={item.image_url || 'https://placehold.co/100x100?text=No+Img'}
                          alt={item.name}
                          style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', flexShrink: 0, border: `1px solid ${THEME.border}` }}
                          onError={(e) => { e.currentTarget.src = 'https://placehold.co/100x100?text=No+Img'; }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, marginBottom: 2 }}>
                            <Text strong style={{ color: '#334155', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {item.name}
                            </Text>
                            <Text type="success" strong style={{ whiteSpace: 'nowrap' }}>{item.sold_count} món</Text>
                          </div>
                          <Progress
                            percent={(item.sold_count / top) * 100}
                            strokeColor={THEME.primaryGreen}
                            showInfo={false}
                            size="small"
                            trailColor={THEME.borderLight}
                            strokeWidth={5}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </Col>
        </Row>
      </Spin>

      <Modal
        title="Thông báo đơn hàng"
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        footer={null}
        width={560}
      >
        {notifications.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có thông báo đơn hàng mới" />
        ) : (
          notifications.map((item) => (
            <div key={item.id} style={{ padding: '14px 0', borderBottom: `1px solid ${THEME.borderLight}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <div>
                  <Text strong style={{ display: 'block', fontSize: 14, color: THEME.textDark }}>{item.title}</Text>
                  <div style={{ marginTop: 6, color: THEME.textSecondary, fontSize: 13 }}>{item.description}</div>
                </div>
                <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{item.time}</Text>
              </div>
            </div>
          ))
        )}
      </Modal>

      {/* Trạng thái kết nối - phản ánh socket thật, không phải chữ cứng */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', rowGap: 8, gap: 12, justifyContent: 'space-between', alignItems: 'center',
        padding: '14px 20px', borderRadius: 10, marginTop: 20,
        backgroundColor: socketConnected ? THEME.lightGreenBg : THEME.warningBg,
      }}>
        <Text style={{ color: socketConnected ? '#047857' : '#9a3412', fontSize: 13, fontWeight: 500 }}>
          {socketConnected
            ? 'Đang nhận thông báo đơn hàng mới theo thời gian thực.'
            : 'Chưa kết nối được kênh thông báo. Đơn mới sẽ không tự hiện lên — hãy bấm nút tải lại để xem đơn mới nhất.'}
        </Text>
        <Space size={8}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: socketConnected ? THEME.success : THEME.warning }} />
          <span style={{ fontSize: 14, fontWeight: 700, color: socketConnected ? '#047857' : '#9a3412' }}>
            {socketConnected ? 'Đã kết nối' : 'Mất kết nối'}
          </span>
          {!socketConnected && (
            <Button size="small" icon={<ReloadOutlined />} onClick={fetchSummary}>Tải lại số liệu</Button>
          )}
        </Space>
      </div>
    </div>
  );
};

export default Dashboard;
