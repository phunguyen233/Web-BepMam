import React, { useCallback, useEffect, useState } from "react";
import { Table, Button, Modal, Form, Input, Space, message, Tag } from "antd";
import { EditOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined, HistoryOutlined } from "@ant-design/icons";
import { customerAPI, Customer } from "../api/customerAPI";
import { orderAPI, Order } from "../api/orderAPI";
import { useAuth } from "../contexts/AuthContext";
import { describeApiError } from "../api/axiosClient";

const STATUS_LABELS: Record<string, { text: string; color: string }> = {
  pending: { text: "Đang chờ", color: "gold" },
  completed: { text: "Hoàn thành", color: "green" },
  cancelled: { text: "Đã hủy", color: "red" },
};

const Customers: React.FC = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  // Từ khoá đã "hãm" lại - gọi API theo từng phím gõ là hàng chục lượt truy vấn vô ích.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState<Customer>({
    name: "",
    phone: "",
    address: "",
  });
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);

  // Chỉ tải về đúng trang đang xem, tìm kiếm làm ở server.
  //
  // Bản cũ tải TOÀN BỘ khách hàng VÀ toàn bộ đơn hàng của cửa hàng ngay khi mở
  // trang - chỉ để phục vụ một hộp thoại lịch sử mua hàng mà phần lớn thời gian
  // không ai mở. Giờ đơn hàng được lấy riêng khi thật sự cần (xem openHistory).
  const fetchCustomers = useCallback(async () => {
    try {
      setLoading(true);
      const result = await customerAPI.getPage({
        page,
        limit: pageSize,
        q: debouncedSearch || undefined,
      });
      setCustomers(result.data);
      setTotalCount(result.total);
    } catch (error: any) {
      console.error("Lỗi khi lấy khách hàng:", error);
      message.error(describeApiError(error, "Không lấy được danh sách khách hàng.").message, 6);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch]);

  const handleReloadPage = async () => {
    await fetchCustomers();
  };

  // Đổi chi nhánh trên Header sẽ tăng branchVersion, kéo theo lần fetch lại
  // dữ liệu của trang này - thay cho việc nạp lại toàn bộ ứng dụng như trước.
  const { branchVersion } = useAuth();

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Đổi từ khoá thì quay về trang 1, nếu không đang ở trang 5 rồi tìm sẽ thấy
  // bảng trống dù kết quả có dữ liệu.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, branchVersion]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers, branchVersion]);

  // Lịch sử mua hàng chỉ tải khi người dùng thật sự mở hộp thoại của một khách,
  // và chỉ tải đơn của đúng khách đó.
  useEffect(() => {
    if (!historyCustomer?.id) {
      setOrders([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        setOrdersLoading(true);
        const result = await orderAPI.getPage({ page: 1, limit: 100, q: historyCustomer.name || '' });
        if (!cancelled) {
          setOrders(result.data.filter(o => o.customer_id === historyCustomer.id));
        }
      } catch (error: any) {
        if (!cancelled) message.error(describeApiError(error, "Không lấy được lịch sử mua hàng.").message, 6);
      } finally {
        if (!cancelled) setOrdersLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [historyCustomer]);

  // Mở form thêm khách hàng
  const handleAddClick = () => {
    setEditingId(null);
    setFormData({
      name: "",
      phone: "",
      address: "",
    });
    setShowForm(true);
  };

  // Mở form sửa khách hàng
  const handleEditClick = (customer: Customer) => {
    setEditingId(customer.id || null);
    setFormData(customer);
    setShowForm(true);
  };

  // Xóa khách hàng
  const handleDeleteCustomer = async (id: number) => {
    try {
      await customerAPI.delete(id);
      message.success("Xóa khách hàng thành công!");
      fetchCustomers();
    } catch (error: any) {
      console.error("Lỗi khi xóa khách hàng:", error);
      message.error(describeApiError(error, "Lỗi khi xóa khách hàng, vui lòng thử lại.").message, 6);
    }
  };

  // (Lịch sử mua hàng được chuyển sang trang Thống kê)
  const validatePhone = (phone: string) => {
    if (!phone) {
      return true;
    }
    if (!/^[0-9]+$/.test(phone)) {
      message.error("Số điện thoại chỉ được chứa chữ số.");
      return false;
    }
    if (phone.length < 8 || phone.length > 12) {
      message.error("Số điện thoại phải từ 8 đến 12 chữ số.");
      return false;
    }
    return true;
  };
  // Xử lý submit form
  const handleSubmit = async (values: any) => {
    try {
      const name = values.name || formData.name;
      const phone = values.phone || formData.phone;
      const address = values.address || formData.address;

      const errs: string[] = [];
      if (!name || !name.trim()) errs.push('Tên khách hàng');
      if (!phone || !phone.trim()) errs.push('Số điện thoại');
      if (errs.length) {
        message.error('Vui lòng điền đầy đủ các trường: ' + errs.join(', '));
        return;
      }
      if (!validatePhone(phone || "")) {
        return;
      }
      if (editingId) {
        // Cập nhật khách hàng
        await customerAPI.update(editingId, { name, phone, address });
        message.success("Cập nhật khách hàng thành công!");
      } else {
        const existsByPhone = customers.some(c => c.phone === phone);
        if (existsByPhone) {
          message.error("Số điện thoại đã tồn tại trong danh sách khách hàng!");
          return;
        }
        // Nếu chưa trùng, tạo mới
        await customerAPI.create({ name, phone, address });
        message.success("Thêm khách hàng thành công!");
      }
      setShowForm(false);
      fetchCustomers();
    } catch (error: any) {
      console.error("Lỗi:", error);
      message.error(describeApiError(error, "Lỗi khi lưu khách hàng, vui lòng thử lại.").message, 6);
    }
  };

  // Server đã lọc sẵn theo từ khoá (tên, mã khách, số điện thoại).
  const filteredCustomers = customers;

  const columns = [
    {
      title: "Mã khách",
      dataIndex: "customer_code",
      key: "customer_code",
      render: (code: string, record: Customer) => code || record.id,
    },
    {
      title: "Tên khách hàng",
      dataIndex: "name",
      key: "name",
    },
    {
      title: "Số điện thoại",
      dataIndex: "phone",
      key: "phone",
    },
    {
      title: "Địa chỉ",
      dataIndex: "address",
      key: "address",
    },
    {
      title: "Đã chi tiêu",
      dataIndex: "total_spent",
      key: "total_spent",
      render: (value: number) => (
        <span style={{ fontWeight: 600, color: '#16a34a' }}>{(value || 0).toLocaleString('vi-VN')}đ</span>
      ),
      sorter: (a: Customer, b: Customer) => (a.total_spent || 0) - (b.total_spent || 0),
    },
    {
      title: "Hành động",
      key: "action",
      render: (_: any, record: Customer) => (
        <Space size="middle">
          <Button
            type="link"
            icon={<HistoryOutlined />}
            onClick={() => setHistoryCustomer(record)}
          >
            Đơn hàng
          </Button>
          <Button
            type="link"
            icon={<EditOutlined />}
            onClick={() => handleEditClick(record)}
          >
            Sửa
          </Button>
          <Button
            type="link"
            danger
            icon={<DeleteOutlined />}
            onClick={() => {
              Modal.confirm({
                title: 'Xác nhận xóa',
                content: 'Bạn có chắc chắn muốn xóa khách hàng này?',
                okText: 'Xóa',
                cancelText: 'Hủy',
                onOk: () => handleDeleteCustomer(record.id || 0),
              });
            }}
          >
            Xóa
          </Button>
        </Space>
      ),
    },
  ];

  const customerOrders = historyCustomer
    ? [...orders].sort((a, b) => new Date(b.created_at || '').getTime() - new Date(a.created_at || '').getTime())
    : [];

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', rowGap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ fontSize: '24px', fontWeight: 'bold' }}>Quản lý khách hàng</h2>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={handleReloadPage}>
            Tải lại
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={handleAddClick}
          >
            Thêm khách hàng
          </Button>
        </Space>
      </div>

      <div style={{ marginBottom: 16 }}>
        <Input
          placeholder="Tìm theo tên, SĐT hoặc địa chỉ..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{ width: 300 }}
        />
      </div>

      <Table
        columns={columns}
        dataSource={filteredCustomers}
        rowKey="id"
        loading={loading}
        pagination={{
          current: page,
          pageSize,
          total: totalCount,
          showSizeChanger: true,
          pageSizeOptions: [20, 50, 100],
          showTotal: (total, range) => `${range[0]}–${range[1]} trên tổng ${total} khách`,
          onChange: (nextPage, nextSize) => {
            setPage(nextPage);
            if (nextSize !== pageSize) setPageSize(nextSize);
          },
        }}
        locale={{ emptyText: debouncedSearch
          ? 'Không có khách hàng nào khớp từ khoá. Thử tìm bằng số điện thoại hoặc mã khách.'
          : 'Chưa có khách hàng nào.' }}
        scroll={{ x: 'max-content' }}
      />

      <Modal
        title={editingId ? "Sửa khách hàng" : "Thêm khách hàng mới"}
        open={showForm}
        onCancel={() => setShowForm(false)}
        footer={null}
      >
        <Form onFinish={handleSubmit} layout="vertical">
          <Form.Item
            label="Tên khách hàng"
            name="name"
            rules={[{ required: true, message: 'Vui lòng nhập tên khách hàng' }]}
          >
            <Input
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
          </Form.Item>

          <Form.Item
            label="Số điện thoại"
            name="phone"
            rules={[{ required: true, message: 'Vui lòng nhập số điện thoại' }]}
          >
            <Input
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
            />
          </Form.Item>

          <Form.Item label="Địa chỉ" name="address">
            <Input.TextArea
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
            />
          </Form.Item>

          <Form.Item>
            <Button type="primary" htmlType="submit">
              {editingId ? "Cập nhật" : "Thêm"}
            </Button>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Lịch sử đơn hàng - ${historyCustomer?.name || ''}`}
        open={!!historyCustomer}
        onCancel={() => setHistoryCustomer(null)}
        footer={null}
        width={700}
      >
        <Table
          dataSource={customerOrders}
          loading={ordersLoading}
          rowKey="id"
          pagination={{ pageSize: 5 }}
          locale={{ emptyText: "Khách hàng chưa có đơn hàng nào" }}
          columns={[
            { title: "Mã đơn", dataIndex: "order_code", key: "order_code", render: (v: string, r: Order) => v || `#${r.id}` },
            {
              title: "Ngày đặt",
              dataIndex: "created_at",
              key: "created_at",
              render: (date: string) => date ? new Date(date).toLocaleString('vi-VN') : '—',
            },
            {
              title: "Tổng tiền",
              dataIndex: "total_price",
              key: "total_price",
              render: (v: number) => `${(v || 0).toLocaleString('vi-VN')}đ`,
            },
            {
              title: "Trạng thái",
              dataIndex: "status",
              key: "status",
              render: (status: string) => {
                const cfg = STATUS_LABELS[status || ''] || { text: status, color: 'default' };
                return <Tag color={cfg.color}>{cfg.text}</Tag>;
              },
            },
          ]}
        
          scroll={{ x: 'max-content' }}
          />
      </Modal>
    </div>
  );
};

export default Customers;