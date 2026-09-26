import React, { useEffect, useState } from "react";
import { Card, Alert, Button, message, Spin, Typography, Space, Modal, Form, Input } from "antd";
import { CopyOutlined, ReloadOutlined, CheckCircleOutlined, EditOutlined, ExclamationCircleOutlined } from "@ant-design/icons";
import axiosClient from "../api/axiosClient";
import { shopsAPI } from "../api/shopsAPI";
import { describeApiError } from "../api/axiosClient";

const { Title, Text } = Typography;

interface ShopInfo {
  id: number;
  name: string;
  email: string;
  api_key: string;
  created_at: string;
}

const ApiKey: React.FC = () => {
  const [shopInfo, setShopInfo] = useState<ShopInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [copySuccess, setCopySuccess] = useState(false);
  const [showEditForm, setShowEditForm] = useState(false);
  const [savingShop, setSavingShop] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [form] = Form.useForm();

  useEffect(() => {
    fetchShopInfo();
  }, []);

  const fetchShopInfo = async () => {
    try {
      setLoading(true);
      const res = await axiosClient.get("/users/current-shop");
      setShopInfo(res.data);
    } catch (error: any) {
      message.error(describeApiError(error, "Không thể lấy thông tin API key").message, 6);
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = () => {
    if (shopInfo?.api_key) {
      navigator.clipboard.writeText(shopInfo.api_key);
      setCopySuccess(true);
      message.success("Đã sao chép API key!");
      setTimeout(() => setCopySuccess(false), 2000);
    }
  };

  const handleEditShop = async (values: { name: string; email: string }) => {
    if (!shopInfo) return;
    try {
      setSavingShop(true);
      const updated = await shopsAPI.updateShop(shopInfo.id, values);
      setShopInfo(updated);
      message.success("Đã cập nhật thông tin shop!");
      setShowEditForm(false);
    } catch (error: any) {
      message.error(describeApiError(error, "Không thể cập nhật thông tin shop").message, 6);
    } finally {
      setSavingShop(false);
    }
  };

  const regenerateApiKey = async () => {
    try {
      setRegenerating(true);
      const res = await axiosClient.put("/users/current-shop/regenerate-key");
      setShopInfo(res.data);
      // Header và các chỗ khác đọc api_key từ localStorage - không đồng bộ lại
      // thì nút "Xem cửa hàng" sẽ mở link bằng key cũ đã chết.
      try {
        localStorage.setItem("api_key", res.data.api_key);
        const raw = localStorage.getItem("user");
        if (raw) {
          const user = JSON.parse(raw);
          localStorage.setItem("user", JSON.stringify({ ...user, api_key: res.data.api_key }));
        }
      } catch {}
      message.success("Đã tạo API key mới. Hãy cập nhật key này ở mọi nơi đang dùng.");
    } catch (error: any) {
      message.error(describeApiError(error, "Không thể tạo API key mới. Vui lòng thử lại.").message, 6);
    } finally {
      setRegenerating(false);
    }
  };

  // API key là "chìa khóa" của web bán hàng: đổi nó là storefront đang chạy mất
  // kết nối ngay lập tức, khách đang đặt hàng thì trắng trang. Không có đường lùi
  // vì key cũ bị ghi đè, nên bắt buộc phải hỏi lại trước khi làm.
  const confirmRegenerate = () => {
    Modal.confirm({
      title: "Tạo lại API key?",
      icon: <ExclamationCircleOutlined style={{ color: "#ef4444" }} />,
      width: 520,
      content: (
        <div style={{ fontSize: 14, lineHeight: 1.7 }}>
          <div style={{ padding: "10px 12px", background: "#fef2f2", borderRadius: 8, color: "#991b1b" }}>
            Web bán hàng đang chạy sẽ <strong>ngừng hoạt động ngay lập tức</strong> cho tới khi bạn
            cập nhật key mới. Khách đang mở trang đặt hàng sẽ gặp lỗi.
          </div>
          <div style={{ marginTop: 12 }}>
            <strong>Chỉ nên làm khi:</strong> key cũ bị lộ ra ngoài, hoặc bạn nghi ngờ có người lạ
            đang dùng key của cửa hàng.
          </div>
          <div style={{ marginTop: 10, color: "#475569" }}>
            Sau khi tạo lại, hãy sao chép key mới và dán vào mọi nơi đang dùng (cấu hình web bán
            hàng, ứng dụng, tích hợp của bên thứ ba). Key cũ sẽ không dùng được nữa.
          </div>
        </div>
      ),
      okText: "Tôi hiểu, tạo key mới",
      okButtonProps: { danger: true },
      cancelText: "Không, giữ key hiện tại",
      onOk: regenerateApiKey,
    });
  };

  if (loading) {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "400px" }}>
        <Spin size="large" />
      </div>
    );
  }

  if (!shopInfo) {
    return (
      <Card>
        <Alert
          message="Lỗi"
          description="Không tìm thấy thông tin shop. Vui lòng đăng nhập lại."
          type="error"
          showIcon
        />
      </Card>
    );
  }

  return (
    <div style={{ padding: "24px" }}>
      <Title level={2}>Hệ thống API Key</Title>
      
      <Alert
        message="Hướng dẫn sử dụng API"
        description={
          <div>
            <p>Sử dụng API key này để kết nối với shop-frontend hoặc ứng dụng di động.</p>
            <p>Thêm header <code>x-api-key</code> vào mỗi request:</p>
            <pre style={{ 
              background: "#f5f5f5", 
              padding: "12px", 
              borderRadius: "6px",
              marginTop: "8px",
              fontSize: "13px"
            }}>
{`fetch("https://api.yourdomain.com/products", {
  method: "GET",
  headers: {
    "x-api-key": "${shopInfo.api_key}"
  }
});`}
            </pre>
          </div>
        }
        type="info"
        showIcon
        style={{ marginBottom: 24 }}
      />

      <Card
        title="Thông tin Shop"
        style={{ marginBottom: 24 }}
        extra={
          <Button
            icon={<EditOutlined />}
            onClick={() => {
              form.setFieldsValue({ name: shopInfo.name, email: shopInfo.email });
              setShowEditForm(true);
            }}
          >
            Sửa thông tin
          </Button>
        }
      >
        <Space direction="vertical" size="middle" style={{ width: "100%" }}>
          <div>
            <Text strong>Tên Shop: </Text>
            <Text>{shopInfo.name}</Text>
          </div>
          <div>
            <Text strong>Email: </Text>
            <Text>{shopInfo.email || "Chưa cập nhật"}</Text>
          </div>
          <div>
            <Text strong>Ngày tạo: </Text>
            <Text>{new Date(shopInfo.created_at).toLocaleDateString("vi-VN")}</Text>
          </div>
        </Space>
      </Card>

      <Modal
        title="Sửa thông tin shop"
        open={showEditForm}
        onCancel={() => setShowEditForm(false)}
        footer={null}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={handleEditShop}>
          <Form.Item
            label="Tên shop"
            name="name"
            rules={[{ required: true, message: "Vui lòng nhập tên shop" }]}
          >
            <Input placeholder="Tên shop" />
          </Form.Item>
          <Form.Item
            label="Email"
            name="email"
            rules={[{ type: "email", message: "Email không hợp lệ" }]}
          >
            <Input placeholder="Email liên hệ" />
          </Form.Item>
          <Form.Item>
            <Space style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button onClick={() => setShowEditForm(false)}>Hủy</Button>
              <Button type="primary" htmlType="submit" loading={savingShop}>
                Lưu thay đổi
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      <Card 
        title="API Key" 
        extra={
          <Button 
            type="primary" 
            danger 
            icon={<ReloadOutlined />} 
            onClick={confirmRegenerate}
            loading={regenerating}
          >
            Tạo key mới
          </Button>
        }
      >
        <div style={{ 
          display: "flex", 
          alignItems: "center", 
          gap: "12px",
          background: "#f0f0f0",
          padding: "16px",
          borderRadius: "8px"
        }}>
          <code style={{ 
            fontSize: "16px", 
            wordBreak: "break-all",
            flex: 1 
          }}>
            {shopInfo.api_key}
          </code>
          <Button 
            type={copySuccess ? "default" : "primary"}
            icon={copySuccess ? <CheckCircleOutlined /> : <CopyOutlined />}
            onClick={copyToClipboard}
          >
            {copySuccess ? "Đã copy!" : "Copy"}
          </Button>
        </div>
        
        <Alert
          message="Lưu ý bảo mật"
          description="API key này là duy nhất cho tài khoản của bạn. Hãy giữ bí mật và không chia sẻ công khai."
          type="warning"
          showIcon
          style={{ marginTop: 16 }}
        />
      </Card>
    </div>
  );
};

export default ApiKey;