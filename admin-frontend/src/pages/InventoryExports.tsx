import React, { useEffect, useMemo, useState } from "react";
import { Table, Button, Modal, Form, Input, Select, Space, message, InputNumber, Tag, Card, Radio, Popconfirm, Descriptions, Checkbox } from "antd";
import { PlusOutlined, ReloadOutlined, EyeOutlined, DeleteOutlined } from "@ant-design/icons";
import { inventoryExportAPI, InventoryExport, ExportType, ExportSourceType, ExportReason } from "../api/inventoryExportAPI";
import { ingredientAPI, Ingredient } from "../api/ingredientAPI";
import { packagingMaterialAPI, PackagingMaterial } from "../api/packagingMaterialAPI";
import { unitAPI, Unit } from "../api/unitAPI";
import { orderAPI, Order } from "../api/orderAPI";
import { useAuth } from "../contexts/AuthContext";
import { describeApiError } from "../api/axiosClient";

const EXPORT_TYPE_LABELS: Record<ExportType, string> = {
  manual: "Xuất thủ công",
  order: "Theo đơn hàng",
  damage: "Hỏng/hư hại",
  expired: "Hết hạn",
  adjust: "Điều chỉnh kho",
  production: "Sản xuất/chế biến",
  other: "Khác",
};

const EXPORT_REASON_LABELS: Record<ExportReason, string> = {
  normal: "Bình thường",
  expired: "Hết hạn",
  damaged: "Hư hỏng",
  lost: "Thất thoát",
  adjust: "Điều chỉnh",
  other: "Khác",
};

const SOURCE_TYPE_LABELS: Record<ExportSourceType, string> = {
  ingredient: "Nguyên liệu (kho)",
  ingredient_packaging: "Nguyên liệu (đóng gói)",
  packaging_material: "Vật tư",
};

interface DraftLine {
  key: number;
  source_type: "ingredient" | "packaging_material";
  item_id?: number;
  item_name?: string;
  unit_id?: number;
  quantity: number;
  export_reason: ExportReason;
  note?: string;
}

interface OrderExportLine {
  order_item_id: number;
  label: string;
  ordered_quantity: number;
  quantity: number;
  selected: boolean;
}

let draftKeySeq = 1;

const InventoryExports = () => {
  const [exportsList, setExportsList] = useState<InventoryExport[]>([]);
  const [loading, setLoading] = useState(false);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [materials, setMaterials] = useState<PackagingMaterial[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);

  const [showAddModal, setShowAddModal] = useState(false);
  const [exportType, setExportType] = useState<ExportType>("manual");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [lineSourceType, setLineSourceType] = useState<"ingredient" | "packaging_material">("ingredient");
  const [lineItemId, setLineItemId] = useState<number | undefined>(undefined);
  const [lineUnitId, setLineUnitId] = useState<number | undefined>(undefined);
  const [lineQty, setLineQty] = useState<number>(1);
  const [lineReason, setLineReason] = useState<ExportReason>("normal");
  const [submitting, setSubmitting] = useState(false);

  // "Theo đơn hàng" form state
  const [selectedOrderId, setSelectedOrderId] = useState<number | undefined>(undefined);
  const [orderExportLines, setOrderExportLines] = useState<OrderExportLine[]>([]);
  const [orderLoading, setOrderLoading] = useState(false);

  const [detail, setDetail] = useState<InventoryExport | null>(null);

  const fetchExports = async () => {
    try {
      setLoading(true);
      const data = await inventoryExportAPI.getAll();
      setExportsList(data);
    } catch (err: any) {
      console.error(err);
      message.error(describeApiError(err, "Lỗi khi lấy danh sách phiếu xuất kho, vui lòng thử tải lại trang.").message, 6);
    } finally {
      setLoading(false);
    }
  };

  const fetchReferenceData = async () => {
    try {
      const [ingredientsData, materialsData, unitsData, ordersData] = await Promise.all([
        ingredientAPI.getAll(),
        packagingMaterialAPI.getAll(),
        unitAPI.getAll(),
        orderAPI.getAll(),
      ]);
      setIngredients(ingredientsData || []);
      setMaterials(materialsData || []);
      setUnits(unitsData || []);
      setOrders((ordersData || []).filter((o) => o.status !== "cancelled"));
    } catch (err: any) {
      console.error(err);
      message.error(describeApiError(err, "Lỗi khi tải dữ liệu tham chiếu, vui lòng thử lại.").message, 6);
    }
  };

  // Đổi chi nhánh trên Header sẽ tăng branchVersion, kéo theo lần fetch lại
  // dữ liệu của trang này - thay cho việc nạp lại toàn bộ ứng dụng như trước.
  const { branchVersion } = useAuth();

  useEffect(() => {
    fetchExports();
    fetchReferenceData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchVersion]);

  const handleReload = async () => {
    await Promise.all([fetchExports(), fetchReferenceData()]);
  };

  const resetForm = () => {
    setExportType("manual");
    setReason("");
    setNote("");
    setLines([]);
    setLineSourceType("ingredient");
    setLineItemId(undefined);
    setLineUnitId(undefined);
    setLineQty(1);
    setLineReason("normal");
    setSelectedOrderId(undefined);
    setOrderExportLines([]);
  };

  const openAddModal = () => {
    resetForm();
    setShowAddModal(true);
  };

  const currentSourceItems = lineSourceType === "ingredient" ? ingredients : materials;
  const selectedItem = currentSourceItems.find((it) => it.id === lineItemId);
  const compatibleUnits = useMemo(() => {
    if (!selectedItem) return [];
    const itemUnit = units.find((u) => u.id === selectedItem.unit_id);
    if (!itemUnit) return [];
    return units.filter((u) => u.type === itemUnit.type);
  }, [selectedItem, units]);

  const handleAddLine = () => {
    if (!lineItemId) {
      message.error(lineSourceType === "ingredient" ? "Vui lòng chọn nguyên liệu" : "Vui lòng chọn vật tư");
      return;
    }
    if (!lineUnitId) {
      message.error("Vui lòng chọn đơn vị");
      return;
    }
    if (!lineQty || lineQty <= 0) {
      message.error("Số lượng phải lớn hơn 0");
      return;
    }
    const item = currentSourceItems.find((it) => it.id === lineItemId);
    setLines([...lines, {
      key: draftKeySeq++,
      source_type: lineSourceType,
      item_id: lineItemId,
      item_name: item?.name,
      unit_id: lineUnitId,
      quantity: lineQty,
      export_reason: lineReason,
    }]);
    setLineItemId(undefined);
    setLineUnitId(undefined);
    setLineQty(1);
    setLineReason("normal");
  };

  const removeLine = (key: number) => {
    setLines(lines.filter((l) => l.key !== key));
  };

  const handleSelectOrder = async (orderId: number) => {
    setSelectedOrderId(orderId);
    setOrderExportLines([]);
    try {
      setOrderLoading(true);
      const orderDetail = await orderAPI.getById(orderId);
      const orderLines: OrderExportLine[] = (orderDetail.order_items || []).map((item) => ({
        order_item_id: item.id!,
        label: item.variant_name ? `${item.product_name} - ${item.variant_name}` : (item.product_name || `Sản phẩm #${item.product_id}`),
        ordered_quantity: item.quantity,
        quantity: item.quantity,
        selected: false,
      }));
      setOrderExportLines(orderLines);
    } catch (err: any) {
      console.error(err);
      message.error(describeApiError(err, "Lỗi khi lấy chi tiết đơn hàng, vui lòng thử lại.").message, 6);
    } finally {
      setOrderLoading(false);
    }
  };

  const toggleOrderLine = (order_item_id: number, checked: boolean) => {
    setOrderExportLines(orderExportLines.map((l) => (l.order_item_id === order_item_id ? { ...l, selected: checked } : l)));
  };

  const updateOrderLineQty = (order_item_id: number, qty: number) => {
    setOrderExportLines(orderExportLines.map((l) => (l.order_item_id === order_item_id ? { ...l, quantity: qty } : l)));
  };

  const handleSubmit = async () => {
    if (exportType === "order") {
      if (!selectedOrderId) {
        message.error("Vui lòng chọn đơn hàng");
        return;
      }
      const selectedLines = orderExportLines.filter((l) => l.selected);
      if (selectedLines.length === 0) {
        message.error("Vui lòng chọn ít nhất một sản phẩm của đơn hàng để xuất kho");
        return;
      }
      try {
        setSubmitting(true);
        await inventoryExportAPI.create({
          export_type: "order",
          reason: reason || undefined,
          note: note || undefined,
          order_id: selectedOrderId,
          order_items: selectedLines.map((l) => ({ order_item_id: l.order_item_id, quantity: l.quantity })),
        });
        message.success("Đã tạo phiếu xuất kho theo đơn hàng thành công");
        setShowAddModal(false);
        resetForm();
        fetchExports();
        fetchReferenceData();
      } catch (err: any) {
        const backendMessage = err?.response?.data?.error || err?.response?.data?.message;
        const insufficient = err?.response?.data?.insufficient;
        if (insufficient?.length) {
          message.error(`${backendMessage} (còn ${insufficient[0].stock_quantity}, cần ${insufficient[0].needed_quantity} - ${insufficient[0].ingredient_name || ""})`);
        } else {
          message.error(backendMessage || describeApiError(err, "Lỗi khi tạo phiếu xuất kho, vui lòng thử lại.").message, 6);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (lines.length === 0) {
      message.error("Vui lòng thêm ít nhất một dòng nguyên liệu/vật tư để xuất kho");
      return;
    }
    try {
      setSubmitting(true);
      await inventoryExportAPI.create({
        export_type: exportType,
        reason: reason || undefined,
        note: note || undefined,
        items: lines.map((l) => ({
          source_type: l.source_type,
          ingredient_id: l.source_type === "ingredient" ? l.item_id : undefined,
          packaging_material_id: l.source_type === "packaging_material" ? l.item_id : undefined,
          quantity: l.quantity,
          unit_id: l.unit_id!,
          export_reason: l.export_reason,
        })),
      });
      message.success("Đã tạo phiếu xuất kho thành công");
      setShowAddModal(false);
      resetForm();
      fetchExports();
      fetchReferenceData();
    } catch (err: any) {
      const backendMessage = err?.response?.data?.error || err?.response?.data?.message;
      const insufficient = err?.response?.data?.insufficient;
      if (insufficient?.length) {
        message.error(`${backendMessage} (còn ${insufficient[0].stock_quantity}, cần ${insufficient[0].needed_quantity})`);
      } else {
        message.error(backendMessage || describeApiError(err, "Lỗi khi tạo phiếu xuất kho, vui lòng thử lại.").message, 6);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewDetail = async (id: number) => {
    try {
      const data = await inventoryExportAPI.getById(id);
      setDetail(data);
    } catch (err: any) {
      console.error(err);
      message.error(describeApiError(err, "Lỗi khi lấy chi tiết phiếu xuất kho, vui lòng thử lại.").message, 6);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await inventoryExportAPI.delete(id);
      message.success("Đã xóa phiếu xuất kho và hoàn lại tồn kho");
      fetchExports();
      fetchReferenceData();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi xóa phiếu xuất kho, vui lòng thử lại.").message, 6);
    }
  };

  const totalCostOf = (exp: InventoryExport) => (exp.items || []).reduce((sum, it) => sum + Number(it.total_cost || 0), 0);

  const columns = [
    { title: "Mã phiếu", dataIndex: "export_code", key: "export_code", render: (v: string) => <b>{v}</b> },
    {
      title: "Loại",
      dataIndex: "export_type",
      key: "export_type",
      render: (v: ExportType) => <Tag color={v === "manual" ? "default" : v === "order" ? "purple" : v === "damage" || v === "expired" ? "red" : "blue"}>{EXPORT_TYPE_LABELS[v] || v}</Tag>,
    },
    { title: "Đơn hàng", dataIndex: "order_code", key: "order_code", render: (v: string) => v || "—" },
    { title: "Lý do", dataIndex: "reason", key: "reason", render: (v: string) => v || "—" },
    { title: "Số dòng", key: "item_count", render: (_: any, r: InventoryExport) => (r.items || []).length },
    {
      title: "Tổng giá trị",
      key: "total_cost",
      render: (_: any, r: InventoryExport) => `${totalCostOf(r).toLocaleString("vi-VN")}₫`,
    },
    { title: "Người tạo", dataIndex: "created_by_name", key: "created_by_name", render: (v: string) => v || "—" },
    {
      title: "Thời gian",
      dataIndex: "created_at",
      key: "created_at",
      render: (v: string) => (v ? new Date(v).toLocaleString("vi-VN") : "—"),
    },
    {
      title: " ",
      key: "action",
      render: (_: any, r: InventoryExport) => (
        <Space>
          <Button type="link" icon={<EyeOutlined />} onClick={() => handleViewDetail(r.id!)}>Xem</Button>
          <Popconfirm
            title="Xóa phiếu xuất kho này?"
            description="Tồn kho đã xuất sẽ được hoàn lại."
            okText="Xóa"
            cancelText="Hủy"
            onConfirm={() => handleDelete(r.id!)}
          >
            <Button type="link" danger icon={<DeleteOutlined />}>Xóa</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Card variant="borderless" style={{ borderRadius: 20, boxShadow: "0 4px 20px rgba(0,0,0,0.06)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", rowGap: 12, justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <h2 style={{ fontSize: 24, fontWeight: "bold", color: "#111", margin: 0 }}>Xuất kho</h2>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={handleReload}>Tải lại</Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={openAddModal}
            style={{ background: "#22aa44", borderColor: "#22aa44", borderRadius: 10, fontWeight: 600 }}
          >
            Thêm phiếu xuất
          </Button>
        </Space>
      </div>

      <Table columns={columns} dataSource={exportsList} rowKey="id" loading={loading} pagination={{ pageSize: 10, showSizeChanger: false }} bordered={false} 
        scroll={{ x: 'max-content' }}
        />

      {/* Add export modal */}
      <Modal title="Thêm phiếu xuất kho" open={showAddModal} onCancel={() => setShowAddModal(false)} footer={null} width={800}>
        <Form layout="vertical" onFinish={handleSubmit}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
            <Form.Item label="Loại xuất kho">
              <Select value={exportType} onChange={(v) => { setExportType(v); setSelectedOrderId(undefined); setOrderExportLines([]); }}>
                {(Object.keys(EXPORT_TYPE_LABELS) as ExportType[]).map((t) => (
                  <Select.Option key={t} value={t}>{EXPORT_TYPE_LABELS[t]}</Select.Option>
                ))}
              </Select>
            </Form.Item>
            <Form.Item label="Lý do (không bắt buộc)">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: kiểm kê cuối tháng" />
            </Form.Item>
          </div>
          <Form.Item label="Ghi chú (không bắt buộc)">
            <Input.TextArea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </Form.Item>

          {exportType === "order" ? (
            <div style={{ border: "1px solid #d9d9d9", padding: 16, borderRadius: 6, marginBottom: 16 }}>
              <h4>Chọn đơn hàng và sản phẩm cần xuất kho</h4>
              <Form.Item label="Đơn hàng">
                <Select
                  placeholder="Chọn đơn hàng"
                  value={selectedOrderId}
                  showSearch
                  optionFilterProp="children"
                  onChange={handleSelectOrder}
                  style={{ width: "100%" }}
                >
                  {orders.map((o) => (
                    <Select.Option key={o.id} value={o.id}>
                      {o.order_code} - {o.customer_name || "Khách vãng lai"}
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>

              {orderLoading && <p>Đang tải sản phẩm của đơn hàng...</p>}

              {!orderLoading && orderExportLines.length > 0 && (
                <div>
                  {orderExportLines.map((line) => (
                    <div key={line.order_item_id} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                      <Checkbox checked={line.selected} onChange={(e) => toggleOrderLine(line.order_item_id, e.target.checked)} />
                      <span style={{ flex: 1 }}>{line.label} (đã đặt {line.ordered_quantity})</span>
                      <InputNumber
                        min={0.01}
                        max={line.ordered_quantity}
                        value={line.quantity}
                        disabled={!line.selected}
                        onChange={(v) => updateOrderLineQty(line.order_item_id, v || 1)}
                        style={{ width: 100 }}
                      />
                    </div>
                  ))}
                </div>
              )}

              <p style={{ color: "#6b7280", fontSize: 12, marginTop: 8 }}>
                Sẽ trừ nguyên liệu của sản phẩm đã chọn (ưu tiên nguyên liệu đóng gói sẵn trước, sau đó đến kho nguyên liệu) và trừ vật tư đóng gói đi kèm sản phẩm đó.
              </p>
            </div>
          ) : (
            <div style={{ border: "1px solid #d9d9d9", padding: 16, borderRadius: 6, marginBottom: 16 }}>
              <h4>Danh sách nguyên liệu / vật tư xuất</h4>
              {lines.map((line) => (
                <div key={line.key} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <Tag color={line.source_type === "ingredient" ? "green" : "blue"}>{line.source_type === "ingredient" ? "Nguyên liệu" : "Vật tư"}</Tag>
                  <span style={{ flex: 1 }}>{line.item_name}</span>
                  <span>{line.quantity} {units.find((u) => u.id === line.unit_id)?.symbol}</span>
                  <Tag>{EXPORT_REASON_LABELS[line.export_reason]}</Tag>
                  <Button type="link" danger onClick={() => removeLine(line.key)}>Xóa</Button>
                </div>
              ))}

              <div style={{ marginTop: 12 }}>
                <Radio.Group
                  value={lineSourceType}
                  onChange={(e) => { setLineSourceType(e.target.value); setLineItemId(undefined); setLineUnitId(undefined); }}
                  style={{ marginBottom: 8 }}
                >
                  <Radio.Button value="ingredient">Nguyên liệu</Radio.Button>
                  <Radio.Button value="packaging_material">Vật tư</Radio.Button>
                </Radio.Group>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Select
                    placeholder={lineSourceType === "ingredient" ? "Chọn nguyên liệu" : "Chọn vật tư"}
                    style={{ flex: 1, minWidth: 200 }}
                    value={lineItemId}
                    showSearch
                    optionFilterProp="children"
                    onChange={(v) => { setLineItemId(v); setLineUnitId(undefined); }}
                  >
                    {currentSourceItems.map((it) => (
                      <Select.Option key={it.id} value={it.id}>
                        {it.name} (còn {it.stock_quantity} {it.unit_symbol})
                      </Select.Option>
                    ))}
                  </Select>
                  <Select
                    placeholder="Đơn vị"
                    style={{ width: 100 }}
                    value={lineUnitId}
                    onChange={setLineUnitId}
                    disabled={!lineItemId}
                  >
                    {compatibleUnits.map((u) => (
                      <Select.Option key={u.id} value={u.id}>{u.symbol}</Select.Option>
                    ))}
                  </Select>
                  <InputNumber min={0.01} value={lineQty} onChange={(v) => setLineQty(v || 1)} style={{ width: 100 }} />
                  <Select value={lineReason} onChange={setLineReason} style={{ width: 140 }}>
                    {(Object.keys(EXPORT_REASON_LABELS) as ExportReason[]).map((r) => (
                      <Select.Option key={r} value={r}>{EXPORT_REASON_LABELS[r]}</Select.Option>
                    ))}
                  </Select>
                  <Button onClick={handleAddLine}>Thêm dòng</Button>
                </div>
              </div>
            </div>
          )}

          <Form.Item>
            <Button type="primary" htmlType="submit" loading={submitting}>Tạo phiếu xuất kho</Button>
          </Form.Item>
        </Form>
      </Modal>

      {/* Detail modal */}
      <Modal open={!!detail} onCancel={() => setDetail(null)} footer={null} width={700} title={`Chi tiết phiếu xuất ${detail?.export_code || ""}`}>
        {detail && (
          <>
            <Descriptions column={2} bordered size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Loại">{EXPORT_TYPE_LABELS[detail.export_type] || detail.export_type}</Descriptions.Item>
              <Descriptions.Item label="Đơn hàng">{detail.order_code || "—"}</Descriptions.Item>
              <Descriptions.Item label="Người tạo">{detail.created_by_name || "—"}</Descriptions.Item>
              <Descriptions.Item label="Thời gian">{detail.created_at ? new Date(detail.created_at).toLocaleString("vi-VN") : "—"}</Descriptions.Item>
              <Descriptions.Item label="Lý do" span={2}>{detail.reason || "—"}</Descriptions.Item>
              <Descriptions.Item label="Ghi chú" span={2}>{detail.note || "—"}</Descriptions.Item>
            </Descriptions>
            <Table
              pagination={false}
              dataSource={detail.items || []}
              rowKey="id"
              columns={[
                { title: "Tên", render: (_: any, row: any) => row.ingredient_name || row.packaging_material_name },
                { title: "Loại", dataIndex: "source_type", render: (v: ExportSourceType) => SOURCE_TYPE_LABELS[v] || v },
                { title: "Số lượng", render: (_: any, row: any) => `${row.quantity} ${row.unit_symbol || ""}` },
                { title: "Lý do", dataIndex: "export_reason", render: (v: ExportReason) => EXPORT_REASON_LABELS[v] || v },
                { title: "Giá vốn", dataIndex: "total_cost", render: (v: number) => `${Number(v).toLocaleString("vi-VN")}₫` },
              ]}
            
              scroll={{ x: 'max-content' }}
              />
          </>
        )}
      </Modal>
    </Card>
  );
};

export default InventoryExports;
