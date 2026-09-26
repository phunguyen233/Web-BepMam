import React, { useEffect, useState } from "react";
import { Table, Button, Modal, Form, Input, Space, message, Tag, Card, Popconfirm, Checkbox } from "antd";
import { PlusOutlined, EditOutlined, DeleteOutlined, ReloadOutlined, StarOutlined, StarFilled } from "@ant-design/icons";
import { branchAPI, Branch } from "../api/branchAPI";
import { useAuth } from "../contexts/AuthContext";
import { describeApiError } from "../api/axiosClient";

const Branches: React.FC = () => {
    const [branches, setBranches] = useState<Branch[]>([]);
    const [loading, setLoading] = useState(false);
    const [showModal, setShowModal] = useState(false);
    const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [form] = Form.useForm();

    const fetchBranches = async () => {
        try {
            setLoading(true);
            const data = await branchAPI.getAll();
            setBranches(data);
        } catch (err: any) {
            message.error(describeApiError(err, "Lỗi khi tải danh sách chi nhánh").message, 6);
        } finally {
            setLoading(false);
        }
    };

    // Đổi chi nhánh trên Header sẽ tăng branchVersion, kéo theo lần fetch lại
    // dữ liệu của trang này - thay cho việc nạp lại toàn bộ ứng dụng như trước.
    const { branchVersion } = useAuth();

    useEffect(() => {
        fetchBranches();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [branchVersion]);

    const openAddModal = () => {
        setEditingBranch(null);
        form.resetFields();
        setShowModal(true);
    };

    const openEditModal = (branch: Branch) => {
        setEditingBranch(branch);
        form.setFieldsValue({
            code: branch.code,
            name: branch.name,
            phone: branch.phone,
            email: branch.email,
            address: branch.address,
        });
        setShowModal(true);
    };

    const handleSubmit = async (values: any) => {
        try {
            setSubmitting(true);
            if (editingBranch) {
                await branchAPI.update(editingBranch.id, values);
                message.success("Đã cập nhật chi nhánh");
            } else {
                await branchAPI.create(values);
                message.success("Đã thêm chi nhánh mới");
            }
            setShowModal(false);
            fetchBranches();
        } catch (err: any) {
            message.error(describeApiError(err, "Lỗi khi lưu chi nhánh").message, 6);
        } finally {
            setSubmitting(false);
        }
    };

    const handleToggleActive = async (branch: Branch) => {
        try {
            await branchAPI.update(branch.id, { is_active: !branch.is_active });
            message.success(branch.is_active ? "Đã vô hiệu hoá chi nhánh" : "Đã kích hoạt chi nhánh");
            fetchBranches();
        } catch (err: any) {
            message.error(describeApiError(err, "Lỗi khi cập nhật trạng thái").message, 6);
        }
    };

    const handleSetDefault = async (branch: Branch) => {
        try {
            await branchAPI.setDefault(branch.id);
            message.success(`Đã đặt "${branch.name}" làm chi nhánh mặc định`);
            fetchBranches();
        } catch (err: any) {
            message.error(describeApiError(err, "Lỗi khi đặt chi nhánh mặc định").message, 6);
        }
    };

    const handleDelete = async (branch: Branch) => {
        try {
            await branchAPI.delete(branch.id);
            message.success("Đã xóa chi nhánh");
            fetchBranches();
        } catch (err: any) {
            message.error(describeApiError(err, "Lỗi khi xóa chi nhánh").message, 6);
        }
    };

    const columns = [
        {
            title: "Mã",
            dataIndex: "code",
            key: "code",
            render: (code: string, record: Branch) => (
                <Space>
                    {record.is_default && <StarFilled style={{ color: "#f59e0b" }} title="Chi nhánh mặc định" />}
                    <b>{code}</b>
                </Space>
            ),
        },
        { title: "Tên chi nhánh", dataIndex: "name", key: "name" },
        { title: "SĐT", dataIndex: "phone", key: "phone", render: (v: string) => v || "—" },
        { title: "Email", dataIndex: "email", key: "email", render: (v: string) => v || "—" },
        { title: "Địa chỉ", dataIndex: "address", key: "address", render: (v: string) => v || "—" },
        {
            title: "Trạng thái",
            dataIndex: "is_active",
            key: "is_active",
            render: (active: boolean) => <Tag color={active ? "green" : "default"}>{active ? "Đang hoạt động" : "Đã vô hiệu hoá"}</Tag>,
        },
        {
            title: "Hành động",
            key: "action",
            render: (_: any, record: Branch) => (
                <Space size="small">
                    {!record.is_default && (
                        <Button type="text" icon={<StarOutlined />} title="Đặt làm mặc định" onClick={() => handleSetDefault(record)} />
                    )}
                    <Button type="text" icon={<EditOutlined />} onClick={() => openEditModal(record)} />
                    <Button type="text" onClick={() => handleToggleActive(record)}>
                        {record.is_active ? "Vô hiệu hoá" : "Kích hoạt"}
                    </Button>
                    <Popconfirm
                        title="Xóa chi nhánh này?"
                        description="Chỉ xóa được chi nhánh trống (chưa có dữ liệu) và không phải mặc định."
                        onConfirm={() => handleDelete(record)}
                        okText="Xóa"
                        cancelText="Hủy"
                    >
                        <Button type="text" danger icon={<DeleteOutlined />} disabled={record.is_default} />
                    </Popconfirm>
                </Space>
            ),
        },
    ];

    return (
        <Card variant="borderless" style={{ borderRadius: 20, boxShadow: "0 4px 20px rgba(0,0,0,0.06)" }}>
            <div style={{ display: "flex", flexWrap: "wrap", rowGap: 12, justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
                <h2 style={{ fontSize: 24, fontWeight: "bold", color: "#111", margin: 0 }}>Quản lý chi nhánh</h2>
                <Space>
                    <Button icon={<ReloadOutlined />} onClick={fetchBranches}>Tải lại</Button>
                    <Button type="primary" icon={<PlusOutlined />} onClick={openAddModal} style={{ background: "#22aa44", borderColor: "#22aa44" }}>
                        Thêm chi nhánh
                    </Button>
                </Space>
            </div>

            <Table
                columns={columns}
                dataSource={branches}
                rowKey="id"
                loading={loading}
                pagination={{ pageSize: 10 }}
                locale={{ emptyText: "Chưa có chi nhánh nào" }}
            
              scroll={{ x: 'max-content' }}
              />

            <Modal
                title={editingBranch ? "Sửa chi nhánh" : "Thêm chi nhánh mới"}
                open={showModal}
                onCancel={() => setShowModal(false)}
                footer={null}
                destroyOnClose
            >
                <Form form={form} layout="vertical" onFinish={handleSubmit}>
                    <Form.Item label="Mã chi nhánh" name="code" rules={[{ required: true, message: "Vui lòng nhập mã chi nhánh" }]}>
                        <Input placeholder="Ví dụ: HN01" />
                    </Form.Item>
                    <Form.Item label="Tên chi nhánh" name="name" rules={[{ required: true, message: "Vui lòng nhập tên chi nhánh" }]}>
                        <Input placeholder="Ví dụ: Chi nhánh Cầu Giấy" />
                    </Form.Item>
                    <Form.Item label="Số điện thoại" name="phone">
                        <Input placeholder="Số điện thoại chi nhánh" />
                    </Form.Item>
                    <Form.Item label="Email" name="email" rules={[{ type: "email", message: "Email không hợp lệ" }]}>
                        <Input placeholder="Email chi nhánh" />
                    </Form.Item>
                    <Form.Item label="Địa chỉ" name="address">
                        <Input.TextArea rows={2} placeholder="Địa chỉ chi nhánh" />
                    </Form.Item>
                    {!editingBranch && (
                        <Form.Item
                            label="Sao chép dữ liệu từ chi nhánh chính"
                            name="copy_options"
                            extra="Bản ghi được sao chép mới hoàn toàn (id mới, gắn đúng chi nhánh vừa tạo) - không dùng chung với chi nhánh chính. Tồn kho nguyên liệu/vật tư sẽ bắt đầu từ 0."
                        >
                            <Checkbox.Group
                                options={[
                                    { label: "Danh mục", value: "categories" },
                                    { label: "Nguyên liệu", value: "ingredients" },
                                    { label: "Vật tư đóng gói", value: "packaging_materials" },
                                    { label: "Sản phẩm (kèm biến thể & công thức)", value: "products" },
                                ]}
                                style={{ display: "flex", flexDirection: "column", gap: 4 }}
                            />
                        </Form.Item>
                    )}
                    <Form.Item>
                        <Space style={{ display: "flex", justifyContent: "flex-end" }}>
                            <Button onClick={() => setShowModal(false)}>Hủy</Button>
                            <Button type="primary" htmlType="submit" loading={submitting}>
                                {editingBranch ? "Lưu thay đổi" : "Thêm chi nhánh"}
                            </Button>
                        </Space>
                    </Form.Item>
                </Form>
            </Modal>
        </Card>
    );
};

export default Branches;
