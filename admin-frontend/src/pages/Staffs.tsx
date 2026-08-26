import React, { useEffect, useState } from 'react';
import { Button, Card, Table, Modal, Form, Input, Select, Space, message, Popconfirm, Typography, Tag } from 'antd';
import { PlusOutlined, DeleteOutlined, UserAddOutlined, EditOutlined } from '@ant-design/icons';
import { staffAPI } from '../api/staffAPI';
import { branchAPI, Branch } from '../api/branchAPI';

const { Title } = Typography;

const ROLE_LABELS: Record<string, { text: string; color: string }> = {
  staff: { text: 'Nhân viên', color: 'blue' },
  customer: { text: 'Khách hàng', color: 'default' },
};

const Staffs: React.FC = () => {
  const [staffs, setStaffs] = useState<any[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [form] = Form.useForm();
  const [editingStaff, setEditingStaff] = useState<any | null>(null);
  const [editForm] = Form.useForm();
  const [editModalVisible, setEditModalVisible] = useState<boolean>(false);
  const [editSubmitting, setEditSubmitting] = useState<boolean>(false);

  const fetchStaffs = async () => {
    try {
      setLoading(true);
      const data = await staffAPI.getStaffs();
      setStaffs(Array.isArray(data) ? data : []);
    } catch (error: any) {
      console.error(error);
      message.error(error?.response?.data?.error || error?.response?.data?.message || 'Không tải được danh sách nhân viên, vui lòng thử tải lại trang.');
    } finally {
      setLoading(false);
    }
  };

  const fetchBranches = async () => {
    try {
      const data = await branchAPI.getAll();
      setBranches(data);
    } catch (error: any) {
      console.error(error);
      message.error(error?.response?.data?.error || 'Không tải được danh sách chi nhánh');
    }
  };

  useEffect(() => {
    fetchStaffs();
    fetchBranches();
  }, []);

  const handleCreateStaff = async (values: any) => {
    try {
      setSubmitting(true);
      await staffAPI.createStaff({
        name: values.name,
        email: values.email,
        password: values.password,
        role: 'staff',
        branch_id: values.branch_id,
      });
      message.success('Đã tạo tài khoản nhân viên');
      setModalVisible(false);
      form.resetFields();
      fetchStaffs();
    } catch (error: any) {
      console.error(error);
      message.error(error?.response?.data?.error || 'Tạo nhân viên thất bại');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteStaff = async (id: number) => {
    try {
      setLoading(true);
      await staffAPI.deleteStaff(id);
      message.success('Đã xóa tài khoản nhân viên');
      fetchStaffs();
    } catch (error: any) {
      console.error(error);
      message.error(error?.response?.data?.error || 'Xóa tài khoản thất bại');
    } finally {
      setLoading(false);
    }
  };

  const handleEditClick = (record: any) => {
    setEditingStaff(record);
    editForm.setFieldsValue({ name: record.name, email: record.email, role: record.role, branch_id: record.branch_id });
    setEditModalVisible(true);
  };

  const handleUpdateStaff = async (values: any) => {
    if (!editingStaff) return;
    try {
      setEditSubmitting(true);
      await staffAPI.updateStaff(editingStaff.id, values);
      message.success('Đã cập nhật tài khoản');
      setEditModalVisible(false);
      setEditingStaff(null);
      fetchStaffs();
    } catch (error: any) {
      console.error(error);
      message.error(error?.response?.data?.error || 'Cập nhật thất bại');
    } finally {
      setEditSubmitting(false);
    }
  };

  const columns = [
    {
      title: 'Họ và tên',
      dataIndex: 'name',
      key: 'name',
    },
    {
      title: 'Email',
      dataIndex: 'email',
      key: 'email',
    },
    {
      title: 'Vai trò',
      dataIndex: 'role',
      key: 'role',
      render: (role: string) => {
        const cfg = ROLE_LABELS[role] || { text: role, color: 'default' };
        return <Tag color={cfg.color}>{cfg.text}</Tag>;
      },
    },
    {
      title: 'Chi nhánh',
      dataIndex: 'branch_name',
      key: 'branch_name',
      render: (name: string) => name || <span style={{ color: '#9ca3af' }}>Chưa gán</span>,
    },
    {
      title: 'Ngày tạo',
      dataIndex: 'created_at',
      key: 'created_at',
      render: (date: string) => date ? new Date(date).toLocaleDateString('vi-VN') : '—',
    },
    {
      title: 'Hành động',
      key: 'action',
      align: 'center' as const,
      render: (_: any, record: any) => (
        <Space size="small">
          <Button type="text" icon={<EditOutlined />} onClick={() => handleEditClick(record)} />
          <Popconfirm
            title="Bạn có chắc muốn xóa tài khoản này?"
            onConfirm={() => handleDeleteStaff(record.id)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button danger type="text" icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: '0 24px 24px 24px', minHeight: '100vh' }}>
      <Card
        title={<Title level={4} style={{ margin: 0 }}>Quản lý nhân viên</Title>}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalVisible(true)}>
            Tạo tài khoản nhân viên
          </Button>
        }
      >
        <Table
          dataSource={staffs.map((item) => ({ ...item, key: item.id }))}
          columns={columns}
          loading={loading}
          locale={{ emptyText: 'Chưa có nhân viên nào' }}
          pagination={{ pageSize: 8 }}
        />
      </Card>

      <Modal
        title="Tạo tài khoản nhân viên"
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        footer={null}
      >
        <Form layout="vertical" form={form} onFinish={handleCreateStaff}>
          <Form.Item
            label="Họ và tên"
            name="name"
            rules={[{ required: true, message: 'Vui lòng nhập họ và tên' }]}
          >
            <Input placeholder="Nhập họ tên nhân viên" />
          </Form.Item>
          <Form.Item
            label="Email"
            name="email"
            rules={[
              { required: true, message: 'Vui lòng nhập email' },
              { type: 'email', message: 'Email không hợp lệ' },
            ]}
          >
            <Input placeholder="Nhập email nhân viên" />
          </Form.Item>
          <Form.Item
            label="Mật khẩu"
            name="password"
            rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }, { min: 6, message: 'Mật khẩu phải ít nhất 6 ký tự' }]}
          >
            <Input.Password placeholder="Nhập mật khẩu" />
          </Form.Item>
          <Form.Item
            label="Chi nhánh"
            name="branch_id"
            rules={[{ required: true, message: 'Vui lòng chọn chi nhánh' }]}
            extra="Nhân viên chỉ thấy và thao tác được dữ liệu của chi nhánh này"
          >
            <Select placeholder="Chọn chi nhánh">
              {branches.map((b) => (
                <Select.Option key={b.id} value={b.id}>{b.name}</Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item>
            <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button onClick={() => setModalVisible(false)}>Hủy</Button>
              <Button type="primary" htmlType="submit" loading={submitting} icon={<UserAddOutlined />}>
                Tạo nhân viên
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Sửa tài khoản nhân viên"
        open={editModalVisible}
        onCancel={() => { setEditModalVisible(false); setEditingStaff(null); }}
        footer={null}
        destroyOnClose
      >
        <Form layout="vertical" form={editForm} onFinish={handleUpdateStaff}>
          <Form.Item
            label="Họ và tên"
            name="name"
            rules={[{ required: true, message: 'Vui lòng nhập họ và tên' }]}
          >
            <Input placeholder="Nhập họ tên" />
          </Form.Item>
          <Form.Item
            label="Email"
            name="email"
            rules={[
              { required: true, message: 'Vui lòng nhập email' },
              { type: 'email', message: 'Email không hợp lệ' },
            ]}
          >
            <Input placeholder="Nhập email" />
          </Form.Item>
          <Form.Item label="Vai trò" name="role">
            <Select>
              <Select.Option value="staff">Nhân viên</Select.Option>
              <Select.Option value="customer">Khách hàng</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item label="Chi nhánh" name="branch_id">
            <Select placeholder="Chọn chi nhánh" allowClear>
              {branches.map((b) => (
                <Select.Option key={b.id} value={b.id}>{b.name}</Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item>
            <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button onClick={() => { setEditModalVisible(false); setEditingStaff(null); }}>Hủy</Button>
              <Button type="primary" htmlType="submit" loading={editSubmitting}>
                Lưu thay đổi
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default Staffs;
