import React, { useEffect, useMemo, useState } from "react";
import { Table, Button, Modal, Form, Input, InputNumber, Select, Space, message, DatePicker, Tag, Card, Radio, Switch, Descriptions, Popconfirm } from "antd";
import { PlusOutlined, ReloadOutlined, EyeOutlined, EditOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { promotionAPI } from "../api/promotionAPI";
import { Promotion } from "../types/Promotion";
import { getPromotionStatus } from "../utils/promotionStatus";
import { useAuth } from "../contexts/AuthContext";
import useCurrentUser from "../hooks/useCurrentUser";
import { describeApiError } from "../api/axiosClient";

const emptyFormDefaults = {
  discount_type: "percentage" as const,
  min_order_amount: 0,
  is_active: true,
};

const Promotions = () => {
  const { isStaff } = useCurrentUser();
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Promotion | null>(null);
  const [detail, setDetail] = useState<Promotion | null>(null);
  const [form] = Form.useForm();
  const discountType = Form.useWatch("discount_type", form);
  const discountValue = Form.useWatch("discount_value", form);
  const maxDiscount = Form.useWatch("max_discount_amount", form);
  const minOrderAmount = Form.useWatch("min_order_amount", form);

  const fetchPromotions = async () => {
    try {
      setLoading(true);
      const data = await promotionAPI.getAll();
      setPromotions(data);
    } catch (err: any) {
      console.error(err);
      message.error(describeApiError(err, "Lỗi khi lấy danh sách khuyến mại, vui lòng thử tải lại trang.").message, 6);
    } finally {
      setLoading(false);
    }
  };

  // Đổi chi nhánh trên Header sẽ tăng branchVersion, kéo theo lần fetch lại
  // dữ liệu của trang này - thay cho việc nạp lại toàn bộ ứng dụng như trước.
  const { branchVersion } = useAuth();

  useEffect(() => {
    fetchPromotions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchVersion]);

  const displayedPromotions = useMemo(() => {
    return promotions.filter((p) => {
      if (statusFilter !== "all" && getPromotionStatus(p).key !== statusFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        if (!p.code.toLowerCase().includes(q) && !p.name.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [promotions, statusFilter, query]);

  const openCreateForm = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue(emptyFormDefaults);
    setFormOpen(true);
  };

  const openEditForm = (promo: Promotion) => {
    setEditing(promo);
    form.setFieldsValue({
      ...promo,
      start_at: dayjs(promo.start_at),
      end_at: dayjs(promo.end_at),
    });
    setFormOpen(true);
  };

  const handleToggle = async (promo: Promotion) => {
    try {
      await promotionAPI.toggle(promo.id!);
      message.success(promo.is_active ? "Đã tắt khuyến mại" : "Đã bật khuyến mại");
      fetchPromotions();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi cập nhật trạng thái").message, 6);
    }
  };

  const handleSubmit = async (values: any) => {
    try {
      const payload: Promotion = {
        ...values,
        start_at: values.start_at.toISOString(),
        end_at: values.end_at.toISOString(),
        max_discount_amount: values.discount_type === "percentage" ? (values.max_discount_amount || null) : null,
      };
      if (editing) {
        await promotionAPI.update(editing.id!, payload);
        message.success("Cập nhật khuyến mại thành công");
      } else {
        await promotionAPI.create(payload);
        message.success("Tạo khuyến mại thành công");
      }
      setFormOpen(false);
      fetchPromotions();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi lưu khuyến mại").message, 6);
    }
  };

  const codeLocked = !!editing && (editing.used_count ?? 0) > 0;

  const previewSubtotal = 500000;
  const previewDiscount = (() => {
    if (!discountValue) return 0;
    if (discountType === "fixed") return Math.min(Number(discountValue), previewSubtotal);
    let d = Math.floor((previewSubtotal * Number(discountValue)) / 100);
    if (maxDiscount) d = Math.min(d, Number(maxDiscount));
    return Math.min(d, previewSubtotal);
  })();

  const columns = [
    {
      title: "Mã",
      dataIndex: "code",
      key: "code",
      render: (code: string) => <b>{code}</b>,
    },
    { title: "Tên khuyến mại", dataIndex: "name", key: "name" },
    {
      title: "Giá trị giảm",
      key: "value",
      render: (_: any, promo: Promotion) =>
        promo.discount_type === "percentage"
          ? `${promo.discount_value}%${promo.max_discount_amount ? ` (tối đa ${Number(promo.max_discount_amount).toLocaleString("vi-VN")}đ)` : ""}`
          : `${Number(promo.discount_value).toLocaleString("vi-VN")}đ`,
    },
    {
      title: "Điều kiện",
      key: "condition",
      render: (_: any, promo: Promotion) =>
        promo.min_order_amount ? `Đơn tối thiểu ${Number(promo.min_order_amount).toLocaleString("vi-VN")}đ` : "Không yêu cầu",
    },
    {
      title: "Lượt dùng",
      key: "usage",
      render: (_: any, promo: Promotion) => `${promo.used_count ?? 0}${promo.usage_limit != null ? ` / ${promo.usage_limit}` : ""}`,
    },
    {
      title: "Thời gian",
      key: "time",
      render: (_: any, promo: Promotion) => (
        <div style={{ fontSize: 12 }}>
          <div>Từ: {new Date(promo.start_at).toLocaleString("vi-VN")}</div>
          <div>Đến: {new Date(promo.end_at).toLocaleString("vi-VN")}</div>
        </div>
      ),
    },
    {
      title: "Trạng thái",
      key: "status",
      render: (_: any, promo: Promotion) => {
        const status = getPromotionStatus(promo);
        return <Tag color={status.color}>{status.label}</Tag>;
      },
    },
    {
      title: " ",
      key: "action",
      render: (_: any, promo: Promotion) => (
        <Space>
          <Button type="link" icon={<EyeOutlined />} onClick={() => setDetail(promo)}>Xem</Button>
          {/* Nhân viên áp mã cho khách khi tạo đơn, nhưng không tạo/sửa/bật-tắt
              mã - đó là quyết định kinh doanh của chủ quán. Chỉ hiện trạng thái. */}
          {isStaff ? (
            <Tag color={promo.is_active ? "success" : "default"} bordered={false}>
              {promo.is_active ? "Đang bật" : "Đang tắt"}
            </Tag>
          ) : (
            <>
              <Button type="link" icon={<EditOutlined />} onClick={() => openEditForm(promo)}>Sửa</Button>
              <Popconfirm
                title={promo.is_active ? "Tắt khuyến mại này?" : "Bật lại khuyến mại này?"}
                onConfirm={() => handleToggle(promo)}
              >
                <Switch checked={promo.is_active} size="small" />
              </Popconfirm>
            </>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Card variant="borderless" style={{ borderRadius: 20, boxShadow: "0 4px 20px rgba(0,0,0,0.06)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", rowGap: 12, justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <h2 style={{ fontSize: 24, fontWeight: "bold", color: "#111", margin: 0 }}>Quản lý khuyến mại</h2>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={fetchPromotions}>Tải lại</Button>
          {!isStaff && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={openCreateForm}
              style={{ background: "#22aa44", borderColor: "#22aa44", borderRadius: 10, fontWeight: 600 }}
            >
              Thêm khuyến mại
            </Button>
          )}
        </Space>
      </div>

      <div style={{ marginBottom: 24, display: "flex", flexWrap: "wrap", gap: 12, padding: 20, background: "#fafafa", borderRadius: 16 }}>
        <Input
          placeholder="Tìm theo mã hoặc tên khuyến mại..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: 350, borderRadius: 10 }}
        />
        <Select value={statusFilter} onChange={setStatusFilter} style={{ width: 180 }}>
          <Select.Option value="all">Tất cả trạng thái</Select.Option>
          <Select.Option value="active">Đang diễn ra</Select.Option>
          <Select.Option value="upcoming">Sắp diễn ra</Select.Option>
          <Select.Option value="expired">Đã hết hạn</Select.Option>
          <Select.Option value="exhausted">Đã hết lượt</Select.Option>
          <Select.Option value="inactive">Đã tắt</Select.Option>
        </Select>
      </div>

      <Table
        columns={columns}
        dataSource={displayedPromotions}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 10, showSizeChanger: false }}
        bordered={false}
      
        scroll={{ x: 'max-content' }}
        />

      {/* Create / Edit modal */}
      <Modal
        title={editing ? "Sửa khuyến mại" : "Thêm khuyến mại"}
        open={formOpen}
        onCancel={() => setFormOpen(false)}
        footer={null}
        width={700}
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit} initialValues={emptyFormDefaults}>
          <Form.Item
            label={<span>Mã khuyến mại {codeLocked && <span style={{ color: "#d97706" }}>🔒 đã được sử dụng, không thể đổi</span>}</span>}
            name="code"
            rules={[{ required: true, message: "Vui lòng nhập mã khuyến mại" }]}
          >
            <Input placeholder="VD: SALE20" disabled={codeLocked} style={{ textTransform: "uppercase" }} />
          </Form.Item>

          <Form.Item label="Tên khuyến mại" name="name" rules={[{ required: true, message: "Vui lòng nhập tên khuyến mại" }]}>
            <Input placeholder="VD: Giảm giá mùa hè" />
          </Form.Item>

          <Form.Item label="Mô tả" name="description">
            <Input.TextArea rows={2} placeholder="Mô tả khuyến mại (không bắt buộc)" />
          </Form.Item>

          <Form.Item label="Loại giảm giá" name="discount_type" rules={[{ required: true }]}>
            <Radio.Group>
              <Radio.Button value="percentage">Theo phần trăm (%)</Radio.Button>
              <Radio.Button value="fixed">Số tiền cố định</Radio.Button>
            </Radio.Group>
          </Form.Item>

          <Form.Item
            label={discountType === "fixed" ? "Số tiền giảm (đ)" : "Phần trăm giảm (%)"}
            name="discount_value"
            rules={[{ required: true, message: "Vui lòng nhập giá trị giảm" }]}
          >
            <InputNumber
              min={0}
              max={discountType === "percentage" ? 100 : undefined}
              style={{ width: "100%" }}
              formatter={(v) => (discountType === "fixed" ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : `${v}`)}
            />
          </Form.Item>

          {discountType === "percentage" && (
            <Form.Item label="Số tiền giảm tối đa (đ)" name="max_discount_amount">
              <InputNumber min={0} style={{ width: "100%" }} placeholder="Không giới hạn nếu để trống" />
            </Form.Item>
          )}

          <Form.Item label="Giá trị đơn hàng tối thiểu (đ)" name="min_order_amount">
            <InputNumber min={0} style={{ width: "100%" }} />
          </Form.Item>

          <Form.Item label="Giới hạn số lượt sử dụng" name="usage_limit">
            <InputNumber min={1} style={{ width: "100%" }} placeholder="Không giới hạn nếu để trống" />
          </Form.Item>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
            <Form.Item label="Ngày bắt đầu" name="start_at" rules={[{ required: true, message: "Vui lòng chọn ngày bắt đầu" }]}>
              <DatePicker showTime format="YYYY-MM-DD HH:mm" style={{ width: "100%" }} />
            </Form.Item>
            <Form.Item label="Ngày kết thúc" name="end_at" rules={[{ required: true, message: "Vui lòng chọn ngày kết thúc" }]}>
              <DatePicker showTime format="YYYY-MM-DD HH:mm" style={{ width: "100%" }} />
            </Form.Item>
          </div>

          <Form.Item label="Kích hoạt" name="is_active" valuePropName="checked">
            <Switch />
          </Form.Item>

          {/* Live preview */}
          <Card size="small" style={{ background: "#f6ffed", border: "1px solid #b7eb8f", marginBottom: 16 }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Xem trước (đơn hàng ví dụ {previewSubtotal.toLocaleString("vi-VN")}đ)</div>
            {minOrderAmount && previewSubtotal < Number(minOrderAmount) ? (
              <div style={{ color: "#d97706" }}>Đơn hàng ví dụ chưa đạt tối thiểu {Number(minOrderAmount).toLocaleString("vi-VN")}đ</div>
            ) : (
              <div>
                Giảm: <b style={{ color: "#16a34a" }}>{previewDiscount.toLocaleString("vi-VN")}đ</b>
                {" → Còn lại: "}
                <b>{(previewSubtotal - previewDiscount).toLocaleString("vi-VN")}đ</b>
              </div>
            )}
          </Card>

          <Form.Item>
            <Button type="primary" htmlType="submit">
              {editing ? "Lưu thay đổi" : "Tạo khuyến mại"}
            </Button>
          </Form.Item>
        </Form>
      </Modal>

      {/* Detail modal */}
      <Modal open={!!detail} onCancel={() => setDetail(null)} footer={null} width={600} title="Chi tiết khuyến mại">
        {detail && (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="Mã">{detail.code}</Descriptions.Item>
            <Descriptions.Item label="Tên">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="Mô tả">{detail.description || "—"}</Descriptions.Item>
            <Descriptions.Item label="Loại giảm giá">
              {detail.discount_type === "percentage"
                ? `${detail.discount_value}%${detail.max_discount_amount ? ` (tối đa ${Number(detail.max_discount_amount).toLocaleString("vi-VN")}đ)` : ""}`
                : `${Number(detail.discount_value).toLocaleString("vi-VN")}đ`}
            </Descriptions.Item>
            <Descriptions.Item label="Đơn tối thiểu">{Number(detail.min_order_amount || 0).toLocaleString("vi-VN")}đ</Descriptions.Item>
            <Descriptions.Item label="Lượt dùng">{detail.used_count ?? 0}{detail.usage_limit != null ? ` / ${detail.usage_limit}` : " (không giới hạn)"}</Descriptions.Item>
            <Descriptions.Item label="Thời gian">
              {new Date(detail.start_at).toLocaleString("vi-VN")} → {new Date(detail.end_at).toLocaleString("vi-VN")}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              <Tag color={getPromotionStatus(detail).color}>{getPromotionStatus(detail).label}</Tag>
            </Descriptions.Item>
          </Descriptions>
        )}
        <div style={{ marginTop: 12, color: "#6b7280", fontSize: 12 }}>
          Lịch sử sử dụng theo từng đơn hàng chưa được lưu trong hệ thống, nên chưa thể hiển thị tại đây.
        </div>
      </Modal>
    </Card>
  );
};

export default Promotions;
