import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Table, Button, Modal, Form, Input, Select, Space, message, DatePicker, InputNumber, Tag, Card, Dropdown, Radio, Tooltip } from "antd";
import { EyeOutlined, EditOutlined, PlusOutlined, ReloadOutlined, UserOutlined, PhoneOutlined, EnvironmentOutlined, MoreOutlined, ShoppingCartOutlined, ClockCircleOutlined, CheckCircleOutlined, CloseCircleOutlined, CarOutlined, ExclamationCircleOutlined, QuestionCircleOutlined, DollarOutlined } from "@ant-design/icons";
import dayjs, { Dayjs } from 'dayjs';
import { orderAPI, Order, OrderStatus, OrderPage } from "../api/orderAPI";
import { describeApiError } from "../api/axiosClient";
import { productAPI } from "../api/productAPI";
import { productVariantAPI, VariantStockStatus } from "../api/productVariantAPI";
import { customerAPI } from "../api/customerAPI";
import { promotionAPI } from "../api/promotionAPI";
import { packagingMaterialAPI, PackagingMaterial } from "../api/packagingMaterialAPI";
import { useAuth } from "../contexts/AuthContext";
import useCurrentUser from "../hooks/useCurrentUser";

// Màu và nền cho 4 mức tình trạng nguyên liệu của một món.
// Dùng chung cho cả ô chọn lẫn bảng chi tiết để người dùng đọc một lần là quen.
const STOCK_STYLE: Record<string, { color: string; bg: string; border: string }> = {
    ok:        { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
    low:       { color: '#f97316', bg: '#fff7ed', border: '#fed7aa' },
    out:       { color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
    no_recipe: { color: '#7c3aed', bg: '#faf5ff', border: '#e9d5ff' },
};

// Mirrors backend STATUS_TRANSITIONS in controllers/orders.js - keep in sync.
const STATUS_TRANSITIONS: Record<string, { key: OrderStatus; label: string }[]> = {
    pending: [
        { key: 'shipping', label: 'Xác nhận xử lý (trừ kho)' },  // mở hộp thoại giải thích rõ trước khi trừ
        { key: 'cancelled', label: 'Hủy đơn' },
    ],
    shipping: [
        { key: 'completed', label: 'Hoàn thành' },
        { key: 'cancelled', label: 'Hủy đơn' },
    ],
    completed: [],
    cancelled: [],
};

const Orders = () => {
    const navigate = useNavigate();
    // Nhân viên không xem giá vốn / lợi nhuận. Server đã cắt các trường này khỏi
    // phản hồi (utils/redactForRole.js); ẩn ở đây để giao diện không hiện những
    // dòng trống vô nghĩa.
    const { isStaff } = useCurrentUser();
    const [orders, setOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(false);
    const [query, setQuery] = useState("");
    // Từ khoá đã "hãm" lại - gọi API theo từng phím gõ là hàng chục lượt truy vấn vô ích.
    const [debouncedQuery, setDebouncedQuery] = useState("");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(20);
    const [totalCount, setTotalCount] = useState(0);
    const [summary, setSummary] = useState<OrderPage['summary'] | null>(null);
    const [selectedStatus, setSelectedStatus] = useState<'all' | OrderStatus>('all');
    const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
    const [detail, setDetail] = useState<Order | null>(null);
    const [showAddModal, setShowAddModal] = useState(false);
    const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
    const [customers, setCustomers] = useState<any[]>([]);
    const [products, setProducts] = useState<any[]>([]);

    // add order form state
    const [customerMode, setCustomerMode] = useState<'existing' | 'new' | 'walkin'>('existing');
    const [selectedCustomer, setSelectedCustomer] = useState<number | undefined>(undefined);
    const [newCustomerName, setNewCustomerName] = useState("");
    const [recipientPhone, setRecipientPhone] = useState("");
    const [recipientAddress, setRecipientAddress] = useState("");
    const [deliveryTime, setDeliveryTime] = useState<string | null>(null);
    const [orderItems, setOrderItems] = useState<Array<{ ma_san_pham: number; ten_san_pham?: string; ma_bien_the: number; ten_bien_the?: string; so_luong: number; don_gia: number }>>([]);
    const [selectedProduct, setSelectedProduct] = useState<number | undefined>(undefined);
    const [selectedVariant, setSelectedVariant] = useState<number | undefined>(undefined);
    const [stockSufficiency, setStockSufficiency] = useState<Record<number, VariantStockStatus>>({});
    const [shippingFee, setShippingFee] = useState<number>(0);
    const [promotionCodeInput, setPromotionCodeInput] = useState("");
    const [appliedPromotion, setAppliedPromotion] = useState<{ code: string; discount_amount: number } | null>(null);
    const [promotionChecking, setPromotionChecking] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    // "Xác nhận xử lý (trừ kho)" modal state - pending -> shipping transition
    const [processingOrder, setProcessingOrder] = useState<Order | null>(null);
    const [packagingMaterials, setPackagingMaterials] = useState<PackagingMaterial[]>([]);
    const [processMaterialLines, setProcessMaterialLines] = useState<Array<{ packaging_material_id: number; name: string; unit_symbol?: string; quantity: number }>>([]);
    const [processSelectedMaterial, setProcessSelectedMaterial] = useState<number | undefined>(undefined);
    const [processSelectedQty, setProcessSelectedQty] = useState<number>(1);
    const [processSubmitting, setProcessSubmitting] = useState(false);

    // "Hoàn thành đơn" modal state - shipping -> completed transition
    const [completingOrder, setCompletingOrder] = useState<Order | null>(null);
    const [completeActualShippingFee, setCompleteActualShippingFee] = useState<number | null>(null);
    const [completeSubmitting, setCompleteSubmitting] = useState(false);

    const statusLabels: Record<string, string> = {
        pending: "Chờ xác nhận",
        shipping: "Đang giao",
        completed: "Hoàn thành",
        cancelled: "Đã hủy",
    };

    // Chỉ tải về đúng trang đang xem, đã lọc sẵn ở server.
    //
    // Bản cũ gọi orderAPI.getAll() kéo TOÀN BỘ đơn hàng về rồi lọc bằng
    // JavaScript. Với vài nghìn đơn thì mỗi lần mở trang là vài megabyte dữ liệu
    // và trình duyệt phải lọc lại từ đầu sau mỗi thao tác.
    const fetchOrders = useCallback(async () => {
        try {
            setLoading(true);
            const result = await orderAPI.getPage({
                page,
                limit: pageSize,
                status: selectedStatus,
                from: dateRange?.[0]?.format('YYYY-MM-DD'),
                to: dateRange?.[1]?.format('YYYY-MM-DD'),
                q: debouncedQuery || undefined,
            });
            setOrders(result.data);
            setTotalCount(result.total);
            setSummary(result.summary);
        } catch (err: any) {
            console.error(err);
            message.error(describeApiError(err, "Không lấy được danh sách đơn hàng.").message, 6);
        } finally {
            setLoading(false);
        }
    }, [page, pageSize, selectedStatus, dateRange, debouncedQuery]);

    // Đổi chi nhánh trên Header sẽ tăng branchVersion, kéo theo lần fetch lại
    // dữ liệu của trang này - thay cho việc nạp lại toàn bộ ứng dụng như trước.
    const { branchVersion } = useAuth();

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedQuery(query.trim()), 400);
        return () => clearTimeout(timer);
    }, [query]);

    // Đổi bộ lọc thì phải quay về trang 1, nếu không người dùng đang ở trang 5
    // rồi lọc lại sẽ thấy bảng trống dù kết quả có dữ liệu.
    useEffect(() => {
        setPage(1);
    }, [selectedStatus, dateRange, debouncedQuery, branchVersion]);

    useEffect(() => {
        fetchOrders();
    }, [fetchOrders, branchVersion]);

    useEffect(() => {
        fetchCustomers();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [branchVersion]);

    const fetchCustomers = async () => {
        try {
            const data = await customerAPI.getAll();
            setCustomers(data);
        } catch (err: any) {
            console.error('Lỗi khi lấy khách hàng', err);
            message.error(describeApiError(err, "Lỗi khi lấy danh sách khách hàng, vui lòng thử lại.").message, 6);
        }
    };

    const fetchProducts = async () => {
        try {
            const data = await productAPI.getAll();
            setProducts(data);
        } catch (err: any) {
            console.error('Lỗi khi lấy sản phẩm', err);
            message.error(describeApiError(err, "Lỗi khi lấy danh sách sản phẩm, vui lòng thử lại.").message, 6);
        }
    };

    const fetchStockSufficiency = async () => {
        try {
            const data = await productVariantAPI.getStockSufficiency();
            setStockSufficiency(data || {});
        } catch (err: any) {
            console.error('Lỗi khi kiểm tra tồn kho nguyên liệu', err);
            message.error(describeApiError(err, "Lỗi khi kiểm tra tồn kho nguyên liệu, vui lòng thử lại.").message, 6);
        }
    };

    const handleReloadPage = async () => {
        await Promise.all([fetchOrders(), fetchCustomers(), fetchProducts()]);
    };


    // Tìm kiếm giờ là một tham số của truy vấn phân trang, nên nút "Tìm" chỉ cần
    // bỏ qua độ trễ gõ phím. Bản cũ gọi một API riêng rồi GHI ĐÈ danh sách, khiến
    // bộ lọc trạng thái/ngày âm thầm mất tác dụng và không có cách nào xoá tìm
    // kiếm ngoài việc tải lại trang.
    const handleSearch = () => {
        setDebouncedQuery(query.trim());
        setPage(1);
    };

    // Thiếu nguyên liệu là lỗi HAY GẶP NHẤT khi xác nhận đơn, và người dùng
    // luôn phải làm đúng một việc tiếp theo: đi nhập kho. Hiện thành hộp thoại
    // liệt kê đủ những thứ còn thiếu kèm nút đi thẳng tới trang nhập kho, thay
    // vì một dòng thông báo trôi mất sau 3 giây và chỉ nêu được món đầu tiên.
    const showInsufficientStock = (backendMessage: string | undefined, insufficient: any[]) => {
        Modal.warning({
            title: 'Không đủ nguyên liệu để xử lý đơn này',
            icon: <ExclamationCircleOutlined style={{ color: '#f97316' }} />,
            width: 520,
            content: (
                <div style={{ fontSize: 14, lineHeight: 1.7 }}>
                    {backendMessage && <div style={{ marginBottom: 10 }}>{backendMessage}</div>}
                    <div style={{ background: '#fff7ed', borderRadius: 8, padding: '10px 12px' }}>
                        {insufficient.map((item: any, index: number) => (
                            <div key={index} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0' }}>
                                <strong>{item.ingredient_name}</strong>
                                <span style={{ color: '#9a3412', whiteSpace: 'nowrap' }}>
                                    còn {item.stock_quantity} · cần {item.needed_quantity}
                                </span>
                            </div>
                        ))}
                    </div>
                    <div style={{ marginTop: 12, color: '#475569' }}>
                        Hãy nhập thêm những nguyên liệu trên rồi quay lại xác nhận đơn. Tồn kho chưa bị
                        trừ, đơn vẫn đang ở trạng thái chờ xác nhận.
                    </div>
                </div>
            ),
            okText: 'Đã hiểu',
            okCancel: true,
            cancelText: 'Đi nhập kho',
            onCancel: () => navigate('/inventory'),
        });
    };

    // Hủy đơn là thao tác một chiều: STATUS_TRANSITIONS không có đường nào đi ra
    // khỏi 'cancelled'. Trước đây chọn "Hủy đơn" trong menu là gọi thẳng API, nên
    // một cú bấm nhầm trong lúc bận là mất đơn của khách, không khôi phục được.
    // Mọi thao tác XÓA trong hệ thống đều đã hỏi lại - việc này cũng phải vậy.
    const confirmCancelOrder = (order: Order) => {
        const stockWasDeducted = order.status === 'shipping';
        Modal.confirm({
            title: `Hủy đơn ${order.order_code || `#${order.id}`}?`,
            icon: <ExclamationCircleOutlined style={{ color: '#ef4444' }} />,
            width: 480,
            content: (
                <div style={{ fontSize: 14, lineHeight: 1.7 }}>
                    <div>
                        Khách hàng: <strong>{order.customer_name || 'Khách vãng lai'}</strong>
                        {' · '}
                        Tổng tiền: <strong>{(Number(order.total_price) || 0).toLocaleString('vi-VN')}₫</strong>
                    </div>
                    <div style={{ marginTop: 12, padding: '10px 12px', background: '#fef2f2', borderRadius: 8, color: '#991b1b' }}>
                        Đơn đã hủy <strong>không thể mở lại</strong>. Nếu khách muốn đặt tiếp, phải tạo đơn mới.
                    </div>
                    <div style={{ marginTop: 10, color: '#475569' }}>
                        {stockWasDeducted
                            ? 'Đơn này đã trừ kho, nên nguyên liệu và vật tư sẽ được hoàn lại kho tự động.'
                            : 'Đơn này chưa trừ kho, nên tồn kho không thay đổi.'}
                        {order.promotion_code ? ` Mã khuyến mại ${order.promotion_code} sẽ được trả lại lượt dùng.` : ''}
                    </div>
                </div>
            ),
            okText: 'Hủy đơn này',
            okButtonProps: { danger: true },
            cancelText: 'Quay lại',
            onOk: () => handleUpdateStatus(order.id!, 'cancelled'),
        });
    };

    const handleUpdateStatus = async (orderId: number, trang_thai: OrderStatus) => {
        try {
            await orderAPI.updateStatus(orderId, trang_thai);
            message.success("Cập nhật trạng thái thành công");
            fetchOrders();
            if (detail?.id === orderId) {
                const updated = await orderAPI.getById(orderId);
                setDetail(updated);
            }
        } catch (err: any) {
            const backendMessage = err?.response?.data?.error || err?.response?.data?.message;
            const insufficient = err?.response?.data?.insufficient;
            if (insufficient?.length) {
                showInsufficientStock(backendMessage, insufficient);
            } else {
                message.error(backendMessage || describeApiError(err, "Cập nhật thất bại").message, 6);
            }
        }
    };

    const openProcessModal = async (order: Order) => {
        try {
            const data = await packagingMaterialAPI.getAll();
            setPackagingMaterials(data);
        } catch (err: any) {
            console.error('Lỗi khi lấy vật tư', err);
            message.error(describeApiError(err, "Lỗi khi lấy danh sách vật tư, vui lòng thử lại.").message, 6);
        }
        setProcessingOrder(order);
        setProcessMaterialLines([]);
        setProcessSelectedMaterial(undefined);
        setProcessSelectedQty(1);
    };

    const addProcessMaterialLine = () => {
        if (!processSelectedMaterial) {
            message.error("Vui lòng chọn vật tư");
            return;
        }
        const mat = packagingMaterials.find(m => m.id === processSelectedMaterial);
        if (!mat) return;
        const existing = processMaterialLines.find(l => l.packaging_material_id === processSelectedMaterial);
        if (existing) {
            setProcessMaterialLines(processMaterialLines.map(l =>
                l.packaging_material_id === processSelectedMaterial ? { ...l, quantity: l.quantity + processSelectedQty } : l
            ));
        } else {
            setProcessMaterialLines([...processMaterialLines, {
                packaging_material_id: mat.id,
                name: mat.name,
                unit_symbol: mat.unit_symbol,
                quantity: processSelectedQty,
            }]);
        }
        setProcessSelectedMaterial(undefined);
        setProcessSelectedQty(1);
    };

    const handleConfirmProcess = async () => {
        if (!processingOrder?.id) return;
        try {
            setProcessSubmitting(true);
            const res = await orderAPI.updateStatus(processingOrder.id, 'shipping', {
                packaging_materials: processMaterialLines.map(l => ({ packaging_material_id: l.packaging_material_id, quantity: l.quantity })),
            });
            // Đơn vẫn xử lý xong, nhưng nếu có món chưa khai báo công thức thì
            // kho KHÔNG bị trừ cho món đó và giá vốn ghi 0 - phải nói rõ, nếu
            // không chủ quán sẽ tin vào một con số lợi nhuận cao hơn thực tế.
            const missing = res?.warning_missing_recipe;
            if (missing?.length) {
                Modal.warning({
                    title: 'Đã trừ kho, nhưng có món chưa tính được giá vốn',
                    icon: <ExclamationCircleOutlined style={{ color: '#f97316' }} />,
                    width: 520,
                    content: (
                        <div style={{ fontSize: 14, lineHeight: 1.7 }}>
                            <div>Những món sau <strong>chưa khai báo công thức</strong>:</div>
                            <div style={{ margin: '10px 0', padding: '10px 12px', background: '#fff7ed', borderRadius: 8 }}>
                                {missing.map((m: any, i: number) => (
                                    <div key={i}>• {m.name} × {m.quantity}</div>
                                ))}
                            </div>
                            <div style={{ color: '#475569' }}>
                                Với các món này hệ thống <strong>không trừ được nguyên liệu</strong> và ghi
                                giá vốn bằng 0, nên lợi nhuận của đơn sẽ cao hơn thực tế. Hãy nhờ chủ quán
                                khai báo công thức để những đơn sau tính đúng.
                            </div>
                        </div>
                    ),
                    okText: 'Đã hiểu',
                });
            } else {
                message.success("Đã xác nhận xử lý đơn hàng và trừ kho");
            }
            const orderId = processingOrder.id;
            setProcessingOrder(null);
            fetchOrders();
            if (detail?.id === orderId) {
                const updated = await orderAPI.getById(orderId);
                setDetail(updated);
            }
        } catch (err: any) {
            const backendMessage = err?.response?.data?.error || err?.response?.data?.message;
            const insufficient = err?.response?.data?.insufficient;
            if (insufficient?.length) {
                showInsufficientStock(backendMessage, insufficient);
            } else {
                message.error(backendMessage || describeApiError(err, "Lỗi khi xác nhận xử lý đơn hàng").message, 6);
            }
        } finally {
            setProcessSubmitting(false);
        }
    };

    const openCompleteModal = (order: Order) => {
        setCompletingOrder(order);
        // Mặc định lấy đúng phí ship đã thu của khách.
        //
        // Để trống thì hệ thống coi phí ship thực trả bằng 0 và lợi nhuận đơn bị
        // thổi lên đúng bằng số tiền trả cho shipper. Điền sẵn một con số hợp lý
        // để người dùng chỉ phải sửa khi thực tế khác, thay vì phải nhớ nhập.
        setCompleteActualShippingFee(
            order.actual_shipping_fee ?? (order.shipping_fee ? Number(order.shipping_fee) : 0)
        );
    };

    const handleConfirmComplete = async () => {
        if (!completingOrder?.id) return;
        try {
            setCompleteSubmitting(true);
            await orderAPI.updateStatus(completingOrder.id, 'completed', {
                actual_shipping_fee: completeActualShippingFee,
            });
            message.success("Đơn hàng đã hoàn thành");
            const orderId = completingOrder.id;
            setCompletingOrder(null);
            fetchOrders();
            if (detail?.id === orderId) {
                const updated = await orderAPI.getById(orderId);
                setDetail(updated);
            }
        } catch (err: any) {
            const backendMessage = err?.response?.data?.error || err?.response?.data?.message;
            message.error(backendMessage || describeApiError(err, "Lỗi khi hoàn thành đơn hàng").message, 6);
        } finally {
            setCompleteSubmitting(false);
        }
    };

    const columns = [
        {
    title: "Mã đơn",
    dataIndex: "order_code",
    key: "order_code",
    render: (_: any, record: any) => {
        const statusConfig: any = {
            pending: {
                color: "#faad14",
                bg: "#fff7e6",
                text: "Chờ xác nhận"
            },
            shipping: {
                color: "#1677ff",
                bg: "#e6f4ff",
                text: "Đang giao"
            },
            completed: {
                color: "#22aa44",
                bg: "#f6ffed",
                text: "Đã hoàn thành"
            },
            cancelled: {
                color: "#ff4d4f",
                bg: "#fff1f0",
                text: "Đã hủy"
            }
        };

        const current =
            statusConfig[record.status] ||
            statusConfig.pending;

        return (
            <div>
                <div
                    style={{
                        fontSize: 15,
                        fontWeight: 700,
                        color: "#111827"
                    }}
                >
                    {record.order_code}
                </div>

                <div
                    style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        marginTop: 6,
                        padding: "4px 12px",
                        borderRadius: 20,
                        background: current.bg,
                        color: current.color,
                        fontWeight: 600,
                        fontSize: 13
                    }}
                >
                    ● {current.text}
                </div>
            </div>
        );
    }
},
        {
    title: "Khách hàng",
    key: "customer",
    width: 220,
    render: (_: any, record: any) => (
        <div>
            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 8
                }}
            >
                <UserOutlined
                    style={{
                        color: "#6b7280"
                    }}
                />

                <span
                    style={{
                        fontWeight: 500
                    }}
                >
                    {record.customer_name || "Khách vãng lai"}
                </span>
            </div>

            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    color: "#6b7280"
                }}
            >
                <PhoneOutlined />

                <span>
                    {record.customer_phone || "N/A"}
                </span>
            </div>
        </div>
    ),
},
        {
            title: "Thời gian nhận",
            dataIndex: "delivery_time",
            key: "delivery_time",
            render: (date: string) => date ? new Date(date).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : "Chưa xác định",
        },
        {
    title: "Địa chỉ",
    dataIndex: "shipping_address",
    key: "shipping_address",
    width: 250,
    render: (address: string) => (
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <EnvironmentOutlined style={{ color: "#6b7280", marginTop: 4 }} />
            <span>{address}</span>
        </div>
    )
},
        {
            title: "Tổng tiền",
            dataIndex: "total_price",
            key: "total_price",
           render: (amount: number, record: Order) => (
    <div>
        <div
            style={{
                color: "#22aa44",
                fontSize: 15,
                fontWeight: 500
            }}
        >
            {amount?.toLocaleString("vi-VN")}₫
        </div>
        {!!record.discount_amount && (
            <div style={{ color: "#d97706", fontSize: 12 }}>
                Giảm {record.discount_amount.toLocaleString("vi-VN")}₫{record.promotion_code ? ` (${record.promotion_code})` : ""}
            </div>
        )}
    </div>
),
        },

{
  title: " ",
  key: "action",
  render: (_: any, record: Order) => {
    const nextOptions = STATUS_TRANSITIONS[record.status || 'pending'] || [];
    return (
      <Space>
        <Button
          type="link"
          icon={<EyeOutlined />}
          onClick={() => handleViewDetail(record)}
        >
          Xem chi tiết
        </Button>

        {record.status === 'pending' && (
          <Button
            type="link"
            icon={<EditOutlined />}
            onClick={() => openEditModal(record)}
          >
            Sửa đơn
          </Button>
        )}

        {nextOptions.length > 0 && (
          <Dropdown
            menu={{
              items: nextOptions.map(opt => ({ key: opt.key, label: opt.label, danger: opt.key === 'cancelled' })),
              onClick: ({ key }) => {
                if (key === 'shipping') {
                  openProcessModal(record);
                } else if (key === 'completed') {
                  openCompleteModal(record);
                } else if (key === 'cancelled') {
                  confirmCancelOrder(record);
                } else {
                  handleUpdateStatus(record.id!, key as OrderStatus);
                }
              },
            }}
            trigger={["click"]}
          >
            <Button icon={<MoreOutlined />} shape="circle" />
          </Dropdown>
        )}
      </Space>
    );
  },
},
    ];

    const resetAddOrderForm = () => {
        setCustomerMode('existing');
        setSelectedCustomer(undefined);
        setNewCustomerName("");
        setRecipientPhone("");
        setRecipientAddress("");
        setDeliveryTime(null);
        setOrderItems([]);
        setShippingFee(0);
        setPromotionCodeInput("");
        setAppliedPromotion(null);
    };

    const openAddModal = async () => {
        await Promise.all([fetchCustomers(), fetchProducts(), fetchStockSufficiency()]);
        resetAddOrderForm();
        setEditingOrderId(null);
        setShowAddModal(true);
    };

    // Reuses the same "Thêm đơn hàng" modal/form to edit a pending order - only allowed while
    // status is 'pending' (mirrors the backend guard in updateOrder), since once "Xác nhận xử lý"
    // deducts stock, the order's items are frozen against what was actually taken from inventory.
    const openEditModal = async (order: Order) => {
        await Promise.all([fetchCustomers(), fetchProducts(), fetchStockSufficiency()]);
        setEditingOrderId(order.id || null);
        setCustomerMode(order.customer_id ? 'existing' : 'walkin');
        setSelectedCustomer(order.customer_id || undefined);
        setNewCustomerName(order.customer_name || "");
        setRecipientPhone(order.customer_phone || "");
        setRecipientAddress(order.shipping_address || "");
        setDeliveryTime(order.delivery_time || null);
        setOrderItems((order.order_items || []).map(it => ({
            ma_san_pham: it.product_id,
            ten_san_pham: it.product_name,
            ma_bien_the: it.product_variant_id || 0,
            ten_bien_the: it.variant_name,
            so_luong: it.quantity,
            don_gia: it.price,
        })));
        setSelectedProduct(undefined);
        setSelectedVariant(undefined);
        setShippingFee(order.shipping_fee || 0);
        setPromotionCodeInput(order.promotion_code || "");
        setAppliedPromotion(order.promotion_code ? { code: order.promotion_code, discount_amount: order.discount_amount || 0 } : null);
        setDetail(null);
        setShowAddModal(true);
    };

    const orderSubtotal = orderItems.reduce((total, item) => total + (item.so_luong * item.don_gia), 0);
    const orderDiscount = appliedPromotion?.discount_amount || 0;
    const orderTotal = orderSubtotal - orderDiscount + (shippingFee || 0);

    const handleApplyPromotion = async () => {
        if (!promotionCodeInput.trim()) {
            message.error("Vui lòng nhập mã khuyến mại");
            return;
        }
        if (orderSubtotal <= 0) {
            message.error("Vui lòng thêm sản phẩm trước khi áp dụng mã khuyến mại");
            return;
        }
        try {
            setPromotionChecking(true);
            const result = await promotionAPI.validate(promotionCodeInput.trim(), orderSubtotal);
            setAppliedPromotion({ code: result.promotion_code, discount_amount: result.discount_amount });
            message.success(`Áp dụng mã thành công, giảm ${result.discount_amount.toLocaleString("vi-VN")}₫`);
        } catch (err: any) {
            setAppliedPromotion(null);
            message.error(describeApiError(err, "Mã khuyến mại không hợp lệ").message, 6);
        } finally {
            setPromotionChecking(false);
        }
    };

    // Any change to the items invalidates a previously-applied promotion (its discount was
    // computed off the old subtotal) - staff must re-apply the code to get a fresh amount.
    const addOrderItem = (item: typeof orderItems[number]) => {
        setOrderItems(prev => [...prev, item]);
        setAppliedPromotion(null);
    };
    const updateOrderItemQty = (index: number, qty: number) => {
        setOrderItems(prev => prev.map((it, i) => i === index ? { ...it, so_luong: qty } : it));
        setAppliedPromotion(null);
    };
    const removeOrderItem = (index: number) => {
        setOrderItems(prev => prev.filter((_, i) => i !== index));
        setAppliedPromotion(null);
    };

    const handleAddOrderSubmit = async () => {
        if (orderItems.length === 0) {
            message.error("Vui lòng thêm ít nhất một sản phẩm");
            return;
        }
        // "Khách vãng lai" doesn't require an address (mua tại quầy) - every other mode does.
        if (customerMode !== 'walkin' && !recipientAddress.trim()) {
            message.error("Vui lòng nhập địa chỉ giao");
            return;
        }
        if (customerMode === 'new' && !newCustomerName.trim()) {
            message.error("Vui lòng nhập tên khách hàng");
            return;
        }

        try {
            setSubmitting(true);
            let customerId: number | null = selectedCustomer || null;

            if (customerMode === 'new') {
                const newCustomer = await customerAPI.create({
                    name: newCustomerName.trim(),
                    phone: recipientPhone,
                    address: recipientAddress,
                });
                customerId = newCustomer.id;
            } else if (customerMode === 'walkin' && recipientPhone.trim()) {
                // Only save a customer record if a phone number was actually given - a truly
                // anonymous walk-in (no name/phone) stays customer_id = null.
                const existingCustomer = customers.find(c => c.phone === recipientPhone.trim());
                if (existingCustomer) {
                    customerId = existingCustomer.id!;
                } else {
                    const newCustomer = await customerAPI.create({
                        name: newCustomerName.trim() || "Khách vãng lai",
                        phone: recipientPhone.trim(),
                        address: recipientAddress,
                    });
                    customerId = newCustomer.id;
                }
            }

            const orderData = {
                customer_id: customerId,
                shipping_address: recipientAddress.trim() || "Khách vãng lai (mua tại quầy)",
                promotion_code: appliedPromotion?.code || undefined,
                shipping_fee: shippingFee || 0,
                delivery_time: deliveryTime ? dayjs(deliveryTime).toISOString() : null,
                order_items: orderItems.map(item => ({
                    product_variant_id: item.ma_bien_the,
                    quantity: item.so_luong,
                }))
            };

            if (editingOrderId) {
                await orderAPI.update(editingOrderId, orderData);
                message.success("Cập nhật đơn hàng thành công!");
                if (detail?.id === editingOrderId) {
                    const updated = await orderAPI.getById(editingOrderId);
                    setDetail(updated);
                }
            } else {
                await orderAPI.create(orderData);
                message.success("Tạo đơn hàng thành công!");
            }
            setShowAddModal(false);
            setEditingOrderId(null);
            resetAddOrderForm();
            fetchOrders();
        } catch (error: any) {
            console.error("Lỗi khi lưu đơn hàng:", error);
            const errorMsg = error?.response?.data?.error || error?.message || (editingOrderId ? 'Lỗi khi cập nhật đơn hàng!' : 'Lỗi khi tạo đơn hàng!');
            message.error(errorMsg);
        } finally {
            setSubmitting(false);
        }
    };

    const handleViewDetail = async (orderOrId: Order | number) => {
        const id = typeof orderOrId === 'number' ? orderOrId : orderOrId.id || 0;
        if (!id) return;
        try {
            const data = await orderAPI.getById(id);
            setDetail(data);
        } catch (err: any) {
            console.error(err);
            message.error(describeApiError(err, "Lỗi khi lấy chi tiết đơn hàng, vui lòng thử lại.").message, 6);
        }
    };

    // Highlights the "Đơn hàng hôm nay" button as active when dateRange happens to be exactly today
    const isTodayFilterActive = !!dateRange && !!dateRange[0] && !!dateRange[1]
        && dateRange[0].isSame(dayjs(), 'day') && dateRange[1].isSame(dayjs(), 'day');

    // Server đã lọc sẵn theo trạng thái, khoảng ngày (theo thời gian NHẬN HÀNG)
    // và từ khoá, nên đây đúng là những dòng cần hiển thị.
    const displayedOrders = orders;
    // Các thẻ thống kê đếm trên ĐÚNG tập đơn đang hiển thị trong bảng.
    //
    // Bản cũ đếm trên `orders` (toàn bộ) trong khi bảng hiển thị `displayedOrders`
    // (đã lọc), nên bấm "Đơn hàng hôm nay" thì bảng còn 3 dòng mà thẻ vẫn ghi
    // "Tổng đơn hàng: 847" - người dùng không biết nên tin con số nào.
    //
    // Ngoại lệ có chủ ý: bộ đếm theo trạng thái vẫn tính trên tập đã lọc theo
    // NGÀY nhưng bỏ qua bộ lọc trạng thái, nếu không thì chọn "Chờ xác nhận" sẽ
    // làm 4 thẻ kia về 0 và mất luôn cái nhìn tổng quan.
    // Số liệu tổng do server tính trên TOÀN BỘ đơn khớp bộ lọc, không phải chỉ
    // 20 dòng của trang hiện tại - và cố ý bỏ qua bộ lọc trạng thái để chọn
    // "Chờ xác nhận" vẫn thấy được bức tranh chung của cả 4 trạng thái.
    const countByStatus = (status: OrderStatus) => {
        if (!summary) return 0;
        return status === 'cancelled' ? summary.cancelled : (summary as any)[status] ?? 0;
    };

    // Doanh thu của đơn đã hoàn thành trong phạm vi đang xem - con số chủ quán
    // hỏi đầu tiên mỗi khi mở trang đơn hàng, trước đây không hiện ở đâu cả.
    const scopedRevenue = Number(summary?.revenue ?? 0);

    const scopeHint = dateRange && dateRange[0] && dateRange[1]
        ? `trong khoảng ngày đang chọn (theo thời gian nhận hàng)`
        : `trên toàn bộ đơn hàng`;

    const statCards = [
        { label: "Tổng đơn hàng", value: String(summary?.total ?? 0), hint: `Số đơn ${scopeHint}.`, icon: <ShoppingCartOutlined style={{ fontSize: 20, color: "#16a34a" }} />, bg: "#f0fdf4" },
        { label: "Chờ xác nhận", value: String(countByStatus('pending')), hint: "Đơn chưa trừ kho. Đây là việc cần làm tiếp theo.", icon: <ClockCircleOutlined style={{ fontSize: 20, color: "#f97316" }} />, bg: "#fff7ed" },
        { label: "Đang giao", value: String(countByStatus('shipping')), hint: "Đã trừ kho và đang trên đường giao.", icon: <CarOutlined style={{ fontSize: 20, color: "#1677ff" }} />, bg: "#e6f4ff" },
        { label: "Hoàn thành", value: String(countByStatus('completed')), hint: "Đã giao xong và đã ghi nhận doanh thu.", icon: <CheckCircleOutlined style={{ fontSize: 20, color: "#16a34a" }} />, bg: "#f0fdf4" },
        { label: "Đã hủy", value: String(countByStatus('cancelled')), hint: "Đơn đã hủy. Kho đã được hoàn lại nếu trước đó đơn đã bị trừ kho.", icon: <CloseCircleOutlined style={{ fontSize: 20, color: "#ef4444" }} />, bg: "#fef2f2" },
        // Thẻ doanh thu chỉ hiện với chủ quán.
        ...(!isStaff ? [{ label: "Doanh thu", value: `${scopedRevenue.toLocaleString('vi-VN')}₫`, hint: `Tổng tiền các đơn ĐÃ HOÀN THÀNH ${scopeHint}. Đơn chờ và đơn hủy không được tính.`, icon: <DollarOutlined style={{ fontSize: 20, color: "#16a34a" }} />, bg: "#f0fdf4" }] : []),
    ];

    return (
        <Card
        variant="borderless"
        style={{
            borderRadius: 20,
            boxShadow: "0 4px 20px rgba(0,0,0,0.06)"
        }}
        >


        <div>
            <div style={{ display: 'flex', flexWrap: 'wrap', rowGap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                <h2 style={{ fontSize: 24, fontWeight: 'bold', color: '#111', margin: 0 }}
                    >
                        Quản lý đơn hàng</h2>
                <Space>
                    <Button icon={<ReloadOutlined />} onClick={handleReloadPage}>
                        Tải lại
                    </Button>
                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={openAddModal}
                        style= {{
                            background: "#22aa44",
                            borderColor: "#22aa44",
                            borderRadius: 10,
                            fontWeight: 600
                        }}
                    >
                        Thêm đơn hàng
                    </Button>
                </Space>
            </div>

            <div style={{
                marginBottom: 24,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 12,
                padding: 20,
                background: '#fafafa',
                borderRadius: 16,
                }}>
                <Input
                    placeholder="Tìm kiếm theo mã, khách, sản phẩm..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onPressEnter={handleSearch}
                    style={{
                        width: 350,
                        borderRadius: 10
                    }}
                />
                <Button onClick={handleSearch}>Tìm</Button>
                <Select
                    value={selectedStatus}
                    onChange={(value) => setSelectedStatus(value)}
                    style={{ width: 170 }}
                >
                    <Select.Option value="all">Tất cả</Select.Option>
                    <Select.Option value="pending">Chờ xác nhận</Select.Option>
                    <Select.Option value="shipping">Đang giao</Select.Option>
                    <Select.Option value="completed">Hoàn thành</Select.Option>
                    <Select.Option value="cancelled">Đã hủy</Select.Option>
                </Select>
                <DatePicker.RangePicker
                    value={dateRange as any}
                    onChange={(values) => setDateRange(values as [Dayjs | null, Dayjs | null] | null)}
                    format="DD/MM/YYYY"
                    placeholder={["Thời gian nhận từ", "Đến"]}
                    allowClear
                    style={{ width: 260, borderRadius: 10 }}
                />
                <Button
                    type={isTodayFilterActive ? "primary" : "default"}
                    onClick={() => setDateRange(isTodayFilterActive ? null : [dayjs().startOf('day'), dayjs().endOf('day')])}
                >
                    Đơn hàng hôm nay
                </Button>
            </div>
            {/* Stats Cards */}
<div
  style={{
    display: "grid",
    // auto-fit thay cho "repeat(5, 1fr)" cố định: trên điện thoại 5 cột bị ép
    // xuống còn vài chục pixel mỗi cột, chữ vỡ hết.
    gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
    gap: 16,
    marginBottom: 32,
  }}
>
  {statCards.map((card) => (
    <div
      key={card.label}
      style={{
        backgroundColor: "#fff",
        padding: "12px 16px",
        borderRadius: 16,
        display: "flex",
        alignItems: "center",
        gap: 12,
        border: "1px solid #f3f4f6",
        boxShadow: "0 4px 6px -1px rgba(0,0,0,0.02), 0 2px 4px -2px rgba(0,0,0,0.02)",
      }}
    >
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: "50%",
          backgroundColor: card.bg,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        {card.icon}
      </div>
      <div>
        <div style={{ color: "#6b7280", fontSize: 12, fontWeight: 500, textTransform: "uppercase", display: "flex", alignItems: "center", gap: 4 }}>
          {card.label}
          <Tooltip title={card.hint}>
            <QuestionCircleOutlined style={{ color: "#cbd5e1", fontSize: 11, textTransform: "none" }} />
          </Tooltip>
        </div>
        <div style={{ color: "#111", fontSize: 20, fontWeight: 700, marginTop: 4, wordBreak: "break-word" }}>
          {card.value}
        </div>
      </div>
    </div>
  ))}
</div>

            <Table
                columns={columns}
                dataSource={displayedOrders}
                rowKey="id"
                loading={loading}
                pagination={{
                    current: page,
                    pageSize,
                    total: totalCount,
                    showSizeChanger: true,
                    pageSizeOptions: [20, 50, 100],
                    showTotal: (total, range) => `${range[0]}–${range[1]} trên tổng ${total} đơn`,
                    onChange: (nextPage, nextSize) => {
                        setPage(nextPage);
                        if (nextSize !== pageSize) setPageSize(nextSize);
                    },
                }}
                locale={{ emptyText: debouncedQuery || selectedStatus !== 'all' || dateRange
                    ? 'Không có đơn nào khớp bộ lọc. Thử bỏ bớt điều kiện lọc hoặc nới rộng khoảng ngày.'
                    : 'Chưa có đơn hàng nào.' }}
                scroll={{ x: 'max-content' }}
            />

            {/* Order Detail Modal */}
            <Modal
                open={!!detail}
                onCancel={() => setDetail(null)}
                footer={null}
                width={800}
            >
                {detail && (
                    <div style={{ padding: 10 }}>

                        {/* Header */}
                        <div
                            style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginBottom: 10
                            }}
                        >
                            <h2 style={{ margin: 0 }}>
                                Chi tiết đơn hàng
                            </h2>

                            <Space>
                                {detail.status === 'pending' && (
                                    <Button icon={<EditOutlined />} onClick={() => openEditModal(detail)}>
                                        Sửa đơn
                                    </Button>
                                )}
                                {(STATUS_TRANSITIONS[detail.status || 'pending'] || []).map(opt => (
                                    <Button
                                        key={opt.key}
                                        danger={opt.key === 'cancelled'}
                                        type={opt.key === 'cancelled' ? 'default' : 'primary'}
                                        onClick={() => {
                                            if (opt.key === 'shipping') openProcessModal(detail);
                                            else if (opt.key === 'completed') openCompleteModal(detail);
                                            else handleUpdateStatus(detail.id!, opt.key);
                                        }}
                                    >
                                        {opt.label}
                                    </Button>
                                ))}
                            </Space>
                        </div>

                        {/* Thông tin đơn */}
                        <Card style={{ marginBottom: 20 }}>
                            <div
                                style={{
                                    display: "grid",
                                    gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                                    gap: 20
                                }}
                            >
                                <div>
                                    <div>Mã đơn hàng</div>

                                    <h2>
                                        {detail.order_code || detail.id}
                                    </h2>

                                    <Tag color="green">
                                        {statusLabels[detail.status || "pending"]}
                                    </Tag>
                                </div>

                                <div>
                                    <div>Thời gian đặt hàng</div>

                                    <b>
                                        {new Date(
                                            detail.created_at || ""
                                        ).toLocaleString("vi-VN")}
                                    </b>
                                </div>

                                <div>
                                    <div>Thanh toán</div>

                                    <b>COD</b>
                                </div>

                                <div>
                                    <div>Vận chuyển</div>
                                    <b>Giao hàng nhanh</b>
                                </div>
                            </div>
                        </Card>

                        {/* Khách hàng + Tổng tiền */}
                        <div
                            style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                                gap: 20,
                                marginBottom: 20
                            }}
                        >
                            <Card title="Thông tin khách hàng">
                                <p>
                                    <b>Tên khách:</b>{" "}
                                    {detail.customer_name || customers.find(c => c.id === detail.customer_id)?.name || "Khách vãng lai"}
                                </p>

                                <p>
                                    <b>SĐT:</b>{" "}
                                    {detail.customer_phone || customers.find(c => c.id === detail.customer_id)?.phone || "N/A"}
                                </p>

                                <p>
                                    <b>Địa chỉ giao hàng:</b>{" "}
                                    {detail.shipping_address}
                                </p>

                                <p>
                                    <b>Thời gian giao:</b>{" "}
                                    {detail.delivery_time ? new Date(detail.delivery_time).toLocaleString("vi-VN") : "Chưa xác định"}
                                </p>
                            </Card>

                            <Card title="Thanh toán">
                                <p>
                                    Tạm tính:
                                    <b style={{ float: "right" }}>{(detail.subtotal ?? 0).toLocaleString("vi-VN")}₫</b>
                                </p>
                                {!!detail.discount_amount && (
                                    <p>
                                        Giảm giá{detail.promotion_code ? ` (${detail.promotion_code})` : ""}:
                                        <b style={{ float: "right", color: "#d97706" }}>-{detail.discount_amount.toLocaleString("vi-VN")}₫</b>
                                    </p>
                                )}
                                <p>
                                    Phí ship:
                                    <b style={{ float: "right" }}>{(detail.shipping_fee ?? 0).toLocaleString("vi-VN")}₫</b>
                                </p>

                                <hr />

                                <p style={{ fontSize: 18, color: "red", fontWeight: 700 }}>
                                    Tổng cộng:
                                    <span style={{ float: "right" }}>{detail.total_price?.toLocaleString("vi-VN")}₫</span>
                                </p>

                                <hr />

                                <p style={{ color: "#6b7280" }}>
                                    Phí ship thực tế:
                                    <b style={{ float: "right" }}>
                                        {detail.actual_shipping_fee != null ? `${detail.actual_shipping_fee.toLocaleString("vi-VN")}₫` : "Chưa nhập"}
                                    </b>
                                </p>

                                {!isStaff && (detail.status === 'shipping' || detail.status === 'completed') && (
                                    <>
                                        <p style={{ color: "#6b7280" }}>
                                            Giá vốn nguyên liệu{" "}
                                            <Tooltip title="Tiền nguyên liệu thực tế đã trừ khỏi kho cho đơn này, được KHOÁ LẠI tại thời điểm bấm 'Xác nhận xử lý'. Giá nhập sau này thay đổi cũng không làm số này đổi theo.">
                                                <QuestionCircleOutlined style={{ color: "#cbd5e1", fontSize: 12 }} />
                                            </Tooltip>
                                            : <b style={{ float: "right" }}>{(detail.total_cost ?? 0).toLocaleString("vi-VN")}₫</b>
                                        </p>
                                        <p style={{ color: "#6b7280" }}>
                                            Chi phí vật tư{" "}
                                            <Tooltip title="Ly, hộp, túi, ống hút... mà nhân viên ghi nhận đã dùng cho đơn này. Khác với Nguyên liệu - thứ được pha chế nên món ăn/đồ uống.">
                                                <QuestionCircleOutlined style={{ color: "#cbd5e1", fontSize: 12 }} />
                                            </Tooltip>
                                            : <b style={{ float: "right" }}>{(detail.total_expense ?? 0).toLocaleString("vi-VN")}₫</b>
                                        </p>
                                    </>
                                )}
                                {!isStaff && detail.status === 'completed' && (
                                    <p style={{ color: "#6b7280" }}>
                                        Lợi nhuận{" "}
                                        <Tooltip title="Tổng tiền đơn hàng trừ giá vốn nguyên liệu, trừ chi phí vật tư, trừ phí giao hàng thực tế.">
                                            <QuestionCircleOutlined style={{ color: "#cbd5e1", fontSize: 12 }} />
                                        </Tooltip>
                                        : <b style={{ float: "right", color: (detail.profit ?? 0) >= 0 ? "#16a34a" : "#ef4444" }}>{(detail.profit ?? 0).toLocaleString("vi-VN")}₫</b>
                                    </p>
                                )}
                            </Card>
                        </div>

                        {/* Sản phẩm */}
                        <Card
                            title="Sản phẩm đã đặt"
                            style={{ marginBottom: 20 }}
                        >
                        <Table
                            pagination={false}
                            dataSource={detail.order_items || []}
                            rowKey="id"
                            columns={[
                                {
                                    title: "Tên sản phẩm",
                                    dataIndex: "product_name",
                                    render: (v: string, row: any) => row.variant_name ? `${v} (${row.variant_name})` : v
                                },
                                {
                                    title: "Đơn giá",
                                    dataIndex: "price",
                                    render: (v: number) =>
                                    v?.toLocaleString("vi-VN") + "₫"
                                },
                                {
                                    title: "Số lượng",
                                    dataIndex: "quantity"
                                },
                                {
                                    title: "Thành tiền",
                                    render: (_: any, row: any) =>
                                        (
                                            row.quantity *
                                            row.price
                                        ).toLocaleString("vi-VN") + "₫"
                                }
                            ]}
                        
                          scroll={{ x: 'max-content' }}
                          />
                    </Card>

                    {/* Lịch sử */}
                    <Card title="Lịch sử đơn hàng">
                        <div style={{ padding: 10 }}>
                            <p>
                                ✅ Đơn hàng được tạo
                            </p>

                            <p>
                                🕒 {new Date(
                                    detail.created_at || ""
                                ).toLocaleString("vi-VN")}
                            </p>

                            <p>
                                📦 Trạng thái hiện tại:
                                <b>
                                    {" "}
                                    {statusLabels[
                                        detail.status || "pending"
                                    ]}
                                </b>
                            </p>
                        </div>
                    </Card>

                </div>
            )}
        </Modal>

            {/* Process Order Modal - pending -> shipping: deduct stock + record packaging materials used */}
            <Modal
                title={`Xác nhận xử lý đơn ${processingOrder?.order_code || ''}`}
                open={!!processingOrder}
                onCancel={() => setProcessingOrder(null)}
                onOk={handleConfirmProcess}
                okText="Xác nhận & trừ kho"
                confirmLoading={processSubmitting}
                width={650}
            >
                <div style={{ color: '#6b7280', lineHeight: 1.7 }}>
                    <p style={{ marginBottom: 8 }}>
                        Bước này sẽ <strong>trừ nguyên liệu và túi đóng gói khỏi kho</strong> theo công thức
                        của từng món trong đơn, rồi chuyển đơn sang trạng thái <strong>Đang giao</strong>.
                    </p>
                    <div style={{ background: '#fff7ed', borderRadius: 8, padding: '10px 12px', color: '#9a3412' }}>
                        Sau bước này <strong>không sửa được món trong đơn nữa</strong>, vì kho đã trừ theo
                        đúng những gì đang có trong đơn. Nếu cần đổi món, hãy sửa đơn trước khi xác nhận.
                    </div>
                </div>

                <Form layout="vertical">
                    <div style={{ border: '1px solid #d9d9d9', padding: 16, borderRadius: 6 }}>
                        <h4 style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            Vật tư đóng gói đã sử dụng
                            <Tooltip title="Ly, hộp, túi, ống hút, thìa... Khai báo ở đây để tính đúng chi phí và lợi nhuận của đơn. Bỏ trống cũng được - khi đó chi phí vật tư của đơn bằng 0.">
                                <QuestionCircleOutlined style={{ color: '#cbd5e1', fontSize: 13 }} />
                            </Tooltip>
                        </h4>
                        {processMaterialLines.map((line, index) => (
                            <div key={index} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                                <span style={{ flex: 1 }}>{line.name}</span>
                                <InputNumber
                                    min={0.01}
                                    value={line.quantity}
                                    onChange={(v) => {
                                        const newLines = [...processMaterialLines];
                                        newLines[index].quantity = v || 1;
                                        setProcessMaterialLines(newLines);
                                    }}
                                    style={{ width: 100 }}
                                />
                                <span>{line.unit_symbol}</span>
                                <Button
                                    type="link"
                                    danger
                                    onClick={() => setProcessMaterialLines(processMaterialLines.filter((_, i) => i !== index))}
                                >
                                    Xóa
                                </Button>
                            </div>
                        ))}
                        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                            <Select
                                placeholder="Chọn vật tư"
                                style={{ flex: 1 }}
                                value={processSelectedMaterial}
                                showSearch
                                optionFilterProp="children"
                                onChange={(v) => setProcessSelectedMaterial(v)}
                            >
                                {packagingMaterials.map((m) => (
                                    <Select.Option key={m.id} value={m.id}>
                                        {m.name} (còn {m.stock_quantity} {m.unit_symbol})
                                    </Select.Option>
                                ))}
                            </Select>
                            <InputNumber
                                min={0.01}
                                value={processSelectedQty}
                                onChange={(v) => setProcessSelectedQty(v || 1)}
                                style={{ width: 100 }}
                            />
                            <Button onClick={addProcessMaterialLine}>Thêm</Button>
                        </div>
                    </div>
                </Form>
            </Modal>

            {/* Complete Order Modal - shipping -> completed: record actual shipping fee, then recognize revenue/profit */}
            <Modal
                title={`Hoàn thành đơn ${completingOrder?.order_code || ''}`}
                open={!!completingOrder}
                onCancel={() => setCompletingOrder(null)}
                onOk={handleConfirmComplete}
                okText="Xác nhận hoàn thành"
                confirmLoading={completeSubmitting}
                width={500}
            >
                <div style={{ color: '#6b7280', lineHeight: 1.7 }}>
                    <p style={{ marginBottom: 8 }}>
                        Đơn sẽ chuyển sang <strong>Hoàn thành</strong> và doanh thu được ghi nhận.
                    </p>
                    {completingOrder && Number(completingOrder.shipping_fee || 0) > 0 && (
                        <div style={{ marginBottom: 12, fontSize: 13 }}>
                            Phí ship đã thu của khách:{' '}
                            <strong>{Number(completingOrder.shipping_fee || 0).toLocaleString('vi-VN')}₫</strong>
                        </div>
                    )}
                </div>
                <Form layout="vertical">
                    <Form.Item
                        label={
                            <Space size={6}>
                                Phí ship thực tế trả cho shipper
                                <Tooltip title="Số tiền cửa hàng thực trả cho người giao hàng. Nếu để 0 trong khi thực tế có trả, lợi nhuận của đơn sẽ cao hơn thực tế đúng bằng khoản đó.">
                                    <QuestionCircleOutlined style={{ color: '#cbd5e1' }} />
                                </Tooltip>
                            </Space>
                        }
                        extra="Đã điền sẵn bằng phí thu của khách. Sửa lại nếu thực tế khác, hoặc để 0 nếu khách tự đến lấy."
                    >
                        <InputNumber
                            min={0}
                            value={completeActualShippingFee ?? undefined}
                            onChange={(v) => setCompleteActualShippingFee(v ?? null)}
                            style={{ width: '100%' }}
                            addonAfter="đ"
                            formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                            parser={(v) => Number(`${v}`.replace(/,/g, '')) as any}
                        />
                    </Form.Item>
                </Form>
            </Modal>

            {/* Add/Edit Order Modal - same form for both; editingOrderId switches it into edit mode */}
            <Modal
                title={editingOrderId ? "Sửa đơn hàng" : "Thêm đơn hàng mới"}
                open={showAddModal}
                onCancel={() => { setShowAddModal(false); setEditingOrderId(null); }}
                footer={null}
                width={800}
            >
                <Form onFinish={handleAddOrderSubmit} layout="vertical">
                    <Form.Item label="Khách hàng">
                        <Radio.Group
                            value={customerMode}
                            onChange={(e) => setCustomerMode(e.target.value)}
                            style={{ marginBottom: 12 }}
                        >
                            <Radio.Button value="existing">Khách cũ</Radio.Button>
                            <Radio.Button value="new">Khách mới</Radio.Button>
                            <Radio.Button value="walkin">Khách vãng lai</Radio.Button>
                        </Radio.Group>

                        {customerMode === 'existing' ? (
                            <Select
                                value={selectedCustomer}
                                onChange={(value) => {
                                    setSelectedCustomer(value);
                                    const customer = customers.find(c => c.id === value);
                                    if (customer) {
                                        setRecipientPhone(customer.phone || "");
                                        if (!recipientAddress.trim()) {
                                            setRecipientAddress(customer.address || "");
                                        }
                                    }
                                }}
                                placeholder="Chọn khách hàng (không bắt buộc)"
                                allowClear
                                showSearch
                                optionFilterProp="children"
                                style={{ width: '100%' }}
                            >
                                {customers.map((customer) => (
                                    <Select.Option key={customer.id} value={customer.id}>
                                        {customer.name} - {customer.phone}
                                    </Select.Option>
                                ))}
                            </Select>
                        ) : (
                            <div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                    <Input
                                        placeholder={customerMode === 'walkin' ? "Tên khách hàng (không bắt buộc)" : "Tên khách hàng"}
                                        value={newCustomerName}
                                        onChange={(e) => setNewCustomerName(e.target.value)}
                                    />
                                    <Input
                                        placeholder={customerMode === 'walkin' ? "Số điện thoại (không bắt buộc)" : "Số điện thoại"}
                                        value={recipientPhone}
                                        onChange={(e) => setRecipientPhone(e.target.value)}
                                    />
                                </div>
                                {customerMode === 'walkin' && (
                                    <div style={{ marginTop: 6, fontSize: 12, color: '#6b7280' }}>
                                        Không bắt buộc nhập thông tin. Nếu nhập số điện thoại, khách sẽ được lưu vào trang Khách hàng.
                                    </div>
                                )}
                            </div>
                        )}
                    </Form.Item>

                    {customerMode === 'existing' && (
                        <Form.Item label="Số điện thoại khách">
                            <Input
                                value={recipientPhone}
                                onChange={(e) => setRecipientPhone(e.target.value)}
                                placeholder="Số điện thoại"
                            />
                        </Form.Item>
                    )}

                    <Form.Item label="Thời gian giao (không bắt buộc)">
                        <DatePicker
                            showTime
                            format="YYYY-MM-DD HH:mm:ss"
                            value={deliveryTime ? dayjs(deliveryTime) : null}
                            onChange={(date, dateString) => setDeliveryTime(dateString as string)}
                            placeholder="Chọn thời gian giao"
                            style={{ width: '100%' }}
                        />
                    </Form.Item>

                    <Form.Item
                        label={customerMode === 'walkin' ? "Địa chỉ giao (không bắt buộc)" : "Địa chỉ giao"}
                        required={customerMode !== 'walkin'}
                    >
                        <Input.TextArea
                            value={recipientAddress}
                            onChange={(e) => setRecipientAddress(e.target.value)}
                            placeholder={customerMode === 'walkin' ? "Không bắt buộc - để trống nếu khách mua tại quầy" : "Địa chỉ giao hàng"}
                            rows={2}
                        />
                    </Form.Item>

                    <div style={{ border: '1px solid #d9d9d9', padding: '16px', marginBottom: '16px', borderRadius: '6px' }}>
                        <h4>Sản phẩm trong đơn</h4>
                        {orderItems.map((item, index) => (
                            <div key={index} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                                <span>{item.ten_san_pham}{item.ten_bien_the ? ` (${item.ten_bien_the})` : ''}</span>
                                <InputNumber
                                    min={1}
                                    value={item.so_luong}
                                    onChange={(value) => updateOrderItemQty(index, value || 1)}
                                    style={{ width: '80px' }}
                                />
                                <span>x {item.don_gia.toLocaleString("vi-VN")}₫</span>
                                <span>= {(item.so_luong * item.don_gia).toLocaleString("vi-VN")}₫</span>
                                <Button
                                    type="link"
                                    danger
                                    onClick={() => removeOrderItem(index)}
                                >
                                    Xóa
                                </Button>
                            </div>
                        ))}

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginTop: '16px' }}>
                            <Select
                                placeholder="Chọn sản phẩm"
                                style={{ flex: 1 }}
                                value={selectedProduct}
                                showSearch
                                optionFilterProp="label"
                                onChange={(value) => {
                                    setSelectedProduct(value);
                                    const product = products.find(p => p.id === value);
                                    const variants = product?.variants || [];
                                    setSelectedVariant(variants.length === 1 ? variants[0].id : undefined);
                                }}
                            >
                                {products.map((product) => {
                                    // Tổng hợp trạng thái của các biến thể: chỉ cần còn MỘT biến thể
                                    // làm được là sản phẩm vẫn bán được, nên không dọa người dùng.
                                    const variants = (product.variants || []) as any[];
                                    const statuses = variants.map((v) => stockSufficiency[v.id]).filter(Boolean);
                                    const anyMakeable = statuses.some((st) => st.status === 'ok' || st.status === 'low' || st.status === 'no_recipe');
                                    const allOut = statuses.length > 0 && !anyMakeable;
                                    return (
                                        <Select.Option key={product.id} value={product.id} label={product.name}>
                                            <span style={{ opacity: allOut ? 0.55 : 1 }}>
                                                {allOut
                                                    ? <span style={{ color: STOCK_STYLE.out.color }}>● </span>
                                                    : <span style={{ color: STOCK_STYLE.ok.color }}>● </span>}
                                                {product.name}
                                                {allOut && <span style={{ color: STOCK_STYLE.out.color, fontSize: 12 }}> — hết nguyên liệu</span>}
                                            </span>
                                        </Select.Option>
                                    );
                                })}
                            </Select>
                            <Select
                                placeholder="Chọn biến thể"
                                style={{ flex: 1 }}
                                value={selectedVariant}
                                showSearch
                                optionFilterProp="label"
                                onChange={(value) => setSelectedVariant(value)}
                                disabled={!selectedProduct}
                            >
                                {(products.find(p => p.id === selectedProduct)?.variants || []).map((variant: any) => {
                                    const st = stockSufficiency[variant.id];
                                    const style = STOCK_STYLE[st?.status || 'ok'];
                                    const isOut = st?.status === 'out';
                                    return (
                                        <Select.Option key={variant.id} value={variant.id} label={variant.name}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, opacity: isOut ? 0.6 : 1 }}>
                                                <span>
                                                    <span style={{ color: style.color }}>● </span>
                                                    {variant.name} — {Number(variant.price).toLocaleString("vi-VN")}₫
                                                </span>
                                                {st && (
                                                    <span style={{ color: style.color, fontSize: 12, whiteSpace: 'nowrap' }}>
                                                        {st.status === 'no_recipe'
                                                            ? 'chưa có công thức'
                                                            : st.status === 'out'
                                                                ? 'hết nguyên liệu'
                                                                : `còn ${st.max_quantity}`}
                                                    </span>
                                                )}
                                            </div>
                                        </Select.Option>
                                    );
                                })}
                            </Select>
                            <Button
                                type="primary"
                                onClick={() => {
                                    if (selectedProduct && selectedVariant) {
                                        const product = products.find(p => p.id === selectedProduct);
                                        const variant = (product?.variants || []).find((v: any) => v.id === selectedVariant);
                                        if (product && variant) {
                                            const existingItem = orderItems.find(item => item.ma_bien_the === selectedVariant);
                                            if (existingItem) {
                                                setOrderItems(orderItems.map(item =>
                                                    item.ma_bien_the === selectedVariant
                                                        ? { ...item, so_luong: item.so_luong + 1 }
                                                        : item
                                                ));
                                                setAppliedPromotion(null);
                                            } else {
                                                addOrderItem({
                                                    ma_san_pham: selectedProduct,
                                                    ten_san_pham: product.name,
                                                    ma_bien_the: selectedVariant,
                                                    ten_bien_the: variant.name,
                                                    so_luong: 1,
                                                    don_gia: variant.price
                                                });
                                            }
                                            setSelectedProduct(undefined);
                                            setSelectedVariant(undefined);
                                        }
                                    } else {
                                        message.error("Vui lòng chọn sản phẩm và biến thể");
                                    }
                                }}
                            >
                                Thêm sản phẩm
                            </Button>
                        </div>

                        {/* Bảng tình trạng nguyên liệu của món đang chọn.
                            Nói rõ làm được bao nhiêu phần, lấy từ đâu, và nếu không
                            làm được thì THIẾU ĐÚNG NGUYÊN LIỆU NÀO - thay vì chỉ một
                            dòng "không đủ nguyên liệu" khiến người bán phải tự đi dò. */}
                        {selectedVariant && (() => {
                            const st = stockSufficiency[selectedVariant];
                            if (!st) return null;
                            const style = STOCK_STYLE[st.status];
                            const fromIngredients = (st.max_quantity ?? 0) - st.packaged_available;

                            return (
                                <div style={{
                                    marginTop: 12, padding: '12px 14px', borderRadius: 10,
                                    background: style.bg, border: `1px solid ${style.border}`, fontSize: 13,
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, color: style.color }}>
                                        <span>●</span>
                                        {st.status === 'no_recipe' && 'Món này chưa khai báo công thức'}
                                        {st.status === 'out' && 'Không đủ nguyên liệu để làm món này'}
                                        {st.status === 'low' && `Chỉ còn làm được ${st.max_quantity} phần`}
                                        {st.status === 'ok' && `Còn làm được ${st.max_quantity} phần`}
                                    </div>

                                    {st.status === 'no_recipe' ? (
                                        <div style={{ marginTop: 6, color: '#475569' }}>
                                            Vẫn bán được bình thường, nhưng hệ thống <strong>không trừ được nguyên liệu</strong> và
                                            ghi giá vốn bằng 0, nên lợi nhuận của đơn sẽ cao hơn thực tế.
                                        </div>
                                    ) : (
                                        <>
                                            {(st.packaged_available > 0 || fromIngredients > 0) && (
                                                <div style={{ marginTop: 6, color: '#475569' }}>
                                                    {st.packaged_available > 0 && <>📦 {st.packaged_available} túi đóng gói sẵn</>}
                                                    {st.packaged_available > 0 && fromIngredients > 0 && ' · '}
                                                    {fromIngredients > 0 && <>🥣 {fromIngredients} phần pha từ nguyên liệu kho</>}
                                                </div>
                                            )}

                                            {st.shortages.length > 0 && (
                                                <div style={{ marginTop: 10 }}>
                                                    <div style={{ color: '#475569', marginBottom: 6 }}>Nguyên liệu đang thiếu:</div>
                                                    {st.shortages.map((sh) => (
                                                        <div key={sh.ingredient_id} style={{
                                                            display: 'flex', justifyContent: 'space-between', gap: 12,
                                                            padding: '4px 0', borderBottom: '1px dashed rgba(0,0,0,0.06)',
                                                        }}>
                                                            <span style={{ fontWeight: 500 }}>{sh.ingredient_name}</span>
                                                            <span style={{ color: STOCK_STYLE.out.color, whiteSpace: 'nowrap' }}>
                                                                {sh.needed === null
                                                                    ? (sh.reason || 'Đơn vị không quy đổi được')
                                                                    : <>cần {sh.needed}{sh.unit} · còn {sh.available}{sh.unit}</>}
                                                            </span>
                                                        </div>
                                                    ))}
                                                    <div style={{ marginTop: 10 }}>
                                                        <Button size="small" onClick={() => navigate('/inventory')}>
                                                            Đi nhập kho
                                                        </Button>
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            );
                        })()}
                    </div>

                    <div style={{ border: '1px solid #d9d9d9', padding: '16px', marginBottom: '16px', borderRadius: '6px' }}>
                        <h4>Mã khuyến mại</h4>
                        <div style={{ display: 'flex', gap: 8 }}>
                            <Input
                                placeholder="Nhập mã khuyến mại (không bắt buộc)"
                                value={promotionCodeInput}
                                onChange={(e) => { setPromotionCodeInput(e.target.value); setAppliedPromotion(null); }}
                                style={{ flex: 1 }}
                            />
                            <Button onClick={handleApplyPromotion} loading={promotionChecking}>Áp dụng</Button>
                        </div>
                        {appliedPromotion && (
                            <div style={{ marginTop: 8, color: '#16a34a' }}>
                                ✓ Đã áp dụng mã {appliedPromotion.code}, giảm {appliedPromotion.discount_amount.toLocaleString("vi-VN")}₫
                            </div>
                        )}
                    </div>

                    <Form.Item label="Phí ship (không bắt buộc)">
                        <InputNumber
                            min={0}
                            value={shippingFee}
                            onChange={(v) => setShippingFee(v || 0)}
                            style={{ width: '100%' }}
                        />
                    </Form.Item>

                    <Card size="small" style={{ marginBottom: 16, background: '#fafafa' }}>
                        <p>Tạm tính: <b style={{ float: 'right' }}>{orderSubtotal.toLocaleString("vi-VN")}₫</b></p>
                        {orderDiscount > 0 && (
                            <p>Giảm giá: <b style={{ float: 'right', color: '#d97706' }}>-{orderDiscount.toLocaleString("vi-VN")}₫</b></p>
                        )}
                        <p>Phí ship: <b style={{ float: 'right' }}>{(shippingFee || 0).toLocaleString("vi-VN")}₫</b></p>
                        <hr />
                        <p style={{ fontSize: 18, fontWeight: 'bold' }}>Tổng tiền: <span style={{ float: 'right' }}>{orderTotal.toLocaleString("vi-VN")}₫</span></p>
                    </Card>

                    <Form.Item>
                        <Button type="primary" htmlType="submit" loading={submitting}>
                            {editingOrderId ? "Cập nhật đơn hàng" : "Tạo đơn hàng"}
                        </Button>
                    </Form.Item>
                </Form>
            </Modal>
        </div>
        </Card>
    );
}

export default Orders;
