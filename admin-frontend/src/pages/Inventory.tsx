import React, { useCallback, useEffect, useState } from "react";
import { Table, Button, Modal, Form, Select, Space, message, InputNumber, Tabs, Tag, Input, Alert } from "antd";
import { PlusOutlined, DeleteOutlined, ReloadOutlined, SwapOutlined, MinusOutlined, InboxOutlined, SearchOutlined } from "@ant-design/icons";
import { Ingredient, InventoryLog } from "../types";
import { ingredientAPI } from "../api/ingredientAPI";
import { inventoryImportAPI } from "../api/inventoryImportAPI";
import { inventoryLogAPI } from "../api/inventoryLogAPI";
import { unitAPI, Unit } from "../api/unitAPI";
import { productVariantAPI } from "../api/productVariantAPI";
import { packagingBatchAPI } from "../api/packagingBatchAPI";
import { packagingMaterialAPI, PackagingMaterial } from "../api/packagingMaterialAPI";
import { packagingMaterialImportAPI, PackagingMaterialImport } from "../api/packagingMaterialImportAPI";
import { ingredientPackagingBatchAPI } from "../api/ingredientPackagingBatchAPI";
import { ProductVariant } from "../types/Product";
import { PackagingBatch, PackagingPlan, IngredientPackagingBatch } from "../types/Packaging";
import { useAuth } from "../contexts/AuthContext";
import { describeApiError } from "../api/axiosClient";

const { Option, OptGroup } = Select;

const CHANGE_TYPE_LABELS: Record<string, { text: string; color: string }> = {
  import: { text: "Nhập kho", color: "green" },
  export: { text: "Xuất kho (bán hàng)", color: "orange" },
  adjust: { text: "Điều chỉnh", color: "blue" },
};

const PACKAGING_STATUS_LABELS: Record<string, { text: string; color: string }> = {
  active: { text: "Đang dùng", color: "green" },
  expired: { text: "Hết hạn", color: "default" },
  cancelled: { text: "Đã hủy", color: "red" },
};

const Inventory: React.FC = () => {
  const [imports, setImports] = useState<any[]>([]);
  // Phiếu nhập kho có thể lên tới hàng nghìn dòng theo thời gian, nên tải theo
  // trang thay vì kéo hết về. Các danh mục còn lại (nguyên liệu, đơn vị, vật tư)
  // vốn nhỏ và được dùng để đổ vào các ô chọn, nên vẫn lấy đầy đủ.
  const [importsPage, setImportsPage] = useState(1);
  const [importsPageSize, setImportsPageSize] = useState(20);
  const [importsTotal, setImportsTotal] = useState(0);
  const [logs, setLogs] = useState<InventoryLog[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [loading, setLoading] = useState(false);

  const [logIngredientFilter, setLogIngredientFilter] = useState<number | undefined>(undefined);
  const [logTypeFilter, setLogTypeFilter] = useState<string | undefined>(undefined);

  const [formData, setFormData] = useState({
    ingredient_id: 0,
    quantity: "",
    unit_id: 0,
    import_price: ""
  });

  // Packaging ("kho đóng gói")
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [packagingBatches, setPackagingBatches] = useState<PackagingBatch[]>([]);
  const [expandedPackagingRowKeys, setExpandedPackagingRowKeys] = useState<React.Key[]>([]);
  const [showPackModal, setShowPackModal] = useState(false);
  const [packForm] = Form.useForm();
  const [packVariantId, setPackVariantId] = useState<number | undefined>(undefined);
  const [packQuantity, setPackQuantity] = useState<number | undefined>(undefined);
  const [packPreview, setPackPreview] = useState<PackagingPlan | null>(null);
  const [packPreviewLoading, setPackPreviewLoading] = useState(false);
  const [packSubmitting, setPackSubmitting] = useState(false);
  const [packagingSearch, setPackagingSearch] = useState("");
  const [packMaterialLines, setPackMaterialLines] = useState<Array<{ packaging_material_id: number; name: string; unit_symbol?: string; quantity: number }>>([]);
  const [packSelectedMaterial, setPackSelectedMaterial] = useState<number | undefined>(undefined);
  const [packSelectedMaterialQty, setPackSelectedMaterialQty] = useState<number>(1);

  // Đóng gói theo nguyên liệu
  const [ingredientPackagingBatches, setIngredientPackagingBatches] = useState<IngredientPackagingBatch[]>([]);
  const [expandedIngredientPackagingRowKeys, setExpandedIngredientPackagingRowKeys] = useState<React.Key[]>([]);
  const [showIngredientPackModal, setShowIngredientPackModal] = useState(false);
  const [ingredientPackForm] = Form.useForm();
  const [ingredientPackSubmitting, setIngredientPackSubmitting] = useState(false);
  const [ingredientPackagingSearch, setIngredientPackagingSearch] = useState("");

  // Nhập kho nguyên liệu vật tư
  const [materials, setMaterials] = useState<PackagingMaterial[]>([]);
  const [materialImports, setMaterialImports] = useState<PackagingMaterialImport[]>([]);
  const [showMaterialImportModal, setShowMaterialImportModal] = useState(false);
  const [materialImportLoading, setMaterialImportLoading] = useState(false);
  const [materialImportData, setMaterialImportData] = useState({
    packaging_material_id: 0,
    quantity: "",
    unit_id: 0,
    import_price: ""
  });

  // Đổi chi nhánh trên Header sẽ tăng branchVersion, kéo theo lần fetch lại
  // dữ liệu của trang này - thay cho việc nạp lại toàn bộ ứng dụng như trước.
  const { branchVersion } = useAuth();


  const handleReloadPage = async () => {
    await fetchData();
  };

  const columns = [
    {
      title: "Nguyên liệu",
      dataIndex: "ingredient_id",
      key: "ingredient",
      render: (ingredientId: number) => {
        const ingredient = ingredients.find(i => i.id === ingredientId);
        return ingredient ? ingredient.name : "N/A";
      },
    },
    {
      title: "Số lượng",
      dataIndex: "quantity",
      key: "quantity",
    },
    {
      title: "Đơn vị",
      dataIndex: "unit_id",
      key: "unit",
      render: (unitId: number) => {
        const unit = units.find(u => u.id === unitId);
        return unit ? unit.name : "N/A";
      },
    },
    {
      title: "Giá nhập",
      dataIndex: "import_price",
      key: "import_price",
      render: (price: number) => price ? `${price.toLocaleString()}₫` : "N/A",
    },
    {
      title: "Ngày nhập",
      dataIndex: "created_at",
      key: "created_at",
      render: (date: string) => new Date(date).toLocaleDateString('vi-VN'),
    },
    {
      title: "Hành động",
      key: "action",
      render: (_: any, record: any) => (
        <Space size="middle">
          <Button
            type="link"
            danger
            icon={<DeleteOutlined />}
            onClick={() => {
              Modal.confirm({
                title: 'Xác nhận xóa',
                content: 'Bạn có chắc chắn muốn xóa phiếu nhập này?',
                okText: 'Xóa',
                cancelText: 'Hủy',
                onOk: () => handleDeleteImport(record.id),
              });
            }}
          >
            Xóa
          </Button>
        </Space>
      ),
    },
  ];

  const materialImportColumns = [
    {
      title: "Vật tư",
      dataIndex: "packaging_material_id",
      key: "packaging_material",
      render: (materialId: number, record: PackagingMaterialImport) => record.packaging_material_name || materials.find(m => m.id === materialId)?.name || "N/A",
    },
    {
      title: "Số lượng",
      dataIndex: "quantity",
      key: "quantity",
    },
    {
      title: "Đơn vị",
      dataIndex: "unit_id",
      key: "unit",
      render: (unitId: number) => {
        const unit = units.find(u => u.id === unitId);
        return unit ? unit.name : "N/A";
      },
    },
    {
      title: "Giá nhập",
      dataIndex: "import_price",
      key: "import_price",
      render: (price: number) => price ? `${price.toLocaleString()}₫` : "N/A",
    },
    {
      title: "Ngày nhập",
      dataIndex: "created_at",
      key: "created_at",
      render: (date: string) => date ? new Date(date).toLocaleDateString('vi-VN') : '—',
    },
    {
      title: "Hành động",
      key: "action",
      render: (_: any, record: PackagingMaterialImport) => (
        <Space size="middle">
          <Button
            type="link"
            danger
            icon={<DeleteOutlined />}
            onClick={() => {
              Modal.confirm({
                title: 'Xác nhận xóa',
                content: 'Xóa phiếu nhập này? Số lượng đã nhập sẽ được trừ lại khỏi tồn kho vật tư.',
                okText: 'Xóa',
                cancelText: 'Hủy',
                onOk: () => handleDeleteMaterialImport(record.id),
              });
            }}
          >
            Xóa
          </Button>
        </Space>
      ),
    },
  ];

  const logColumns = [
    {
      title: "Ngày",
      dataIndex: "created_at",
      key: "created_at",
      render: (date: string) => new Date(date).toLocaleString('vi-VN'),
    },
    {
      title: "Nguyên liệu",
      dataIndex: "ingredient_name",
      key: "ingredient_name",
      render: (name: string, record: InventoryLog) => name || ingredients.find(i => i.id === record.ingredient_id)?.name || 'N/A',
    },
    {
      title: "Loại biến động",
      dataIndex: "change_type",
      key: "change_type",
      render: (type: string) => {
        const cfg = CHANGE_TYPE_LABELS[type] || { text: type, color: 'default' };
        return <Tag color={cfg.color}>{cfg.text}</Tag>;
      },
    },
    {
      title: "Số lượng thay đổi",
      dataIndex: "quantity",
      key: "quantity",
      render: (qty: number, record: InventoryLog) => {
        const sign = record.change_type === 'export' ? '-' : (qty >= 0 ? '+' : '');
        const ingredient = ingredients.find(i => i.id === record.ingredient_id);
        const unit = units.find(u => u.id === ingredient?.unit_id);
        return (
          <span style={{ fontWeight: 600, color: record.change_type === 'export' || qty < 0 ? '#ef4444' : '#16a34a' }}>
            {sign}{Math.abs(qty).toLocaleString()} {unit?.symbol || ''}
          </span>
        );
      },
    },
    {
      title: "Ghi chú",
      dataIndex: "note",
      key: "note",
      render: (note: string) => note || <span style={{ color: '#9ca3af' }}>—</span>,
    },
  ];

  const reportFailure = (label: string) => (err: any) => {
    console.error(`Error fetching ${label}:`, err);
    message.error(describeApiError(err, `Không tải được ${label}. Số liệu trên trang có thể chưa đầy đủ.`).message, 6);
    return [];
  };

  // Danh sách phiếu nhập - phần DUY NHẤT thay đổi khi bấm sang trang khác.
  //
  // Trước đây mọi thứ nằm chung một hàm, nên chuyển từ trang 1 sang trang 2 của
  // bảng phiếu nhập là gọi lại cả 9 API (nguyên liệu, đơn vị, nhật ký, biến thể,
  // lô đóng gói, vật tư...) - tải lại vài trăm KB dữ liệu không hề đổi, và bảng
  // giật một nhịp mỗi lần lật trang.
  const fetchImports = useCallback(async () => {
    try {
      const data = await inventoryImportAPI.getPage({ page: importsPage, limit: importsPageSize });
      setImports(data?.data || []);
      setImportsTotal(data?.total || 0);
    } catch (err: any) {
      message.error(describeApiError(err, 'Không tải được danh sách phiếu nhập.').message, 6);
    }
  }, [importsPage, importsPageSize]);

  // Dữ liệu tra cứu: đổ vào các ô chọn và các tab khác. Chỉ tải lại khi vào trang
  // hoặc khi đổi chi nhánh, không liên quan tới việc lật trang phiếu nhập.
  const fetchReferenceData = useCallback(async () => {
    try {
      const [ingredientsData, unitsData, logsData, variantsData, packagingData, materialsData, materialImportsData, ingredientPackagingData] = await Promise.all([
        ingredientAPI.getAll(),
        unitAPI.getAll(),
        inventoryLogAPI.getAll().catch(reportFailure('nhật ký kho')),
        productVariantAPI.getAll().catch(reportFailure('biến thể sản phẩm')),
        packagingBatchAPI.getAll().catch(reportFailure('lô đóng gói')),
        packagingMaterialAPI.getAll().catch(reportFailure('vật tư đóng gói')),
        packagingMaterialImportAPI.getAll().catch(reportFailure('phiếu nhập vật tư')),
        ingredientPackagingBatchAPI.getAll().catch(reportFailure('lô đóng gói nguyên liệu')),
      ]);
      setIngredients(ingredientsData || []);
      setUnits(unitsData || []);
      setLogs((logsData || []).slice().sort((a, b) => (b.id || 0) - (a.id || 0)));
      setVariants(variantsData || []);
      setPackagingBatches(packagingData || []);
      setMaterials(materialsData || []);
      setMaterialImports((materialImportsData || []).slice().sort((a, b) => (b.id || 0) - (a.id || 0)));
      setIngredientPackagingBatches(ingredientPackagingData || []);
    } catch (err: any) {
      message.error(describeApiError(err, 'Không tải được dữ liệu kho.').message, 6);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sau khi nhập/xuất/đóng gói thì cả hai phần đều cũ - tải lại toàn bộ.
  const fetchData = useCallback(async () => {
    await Promise.all([fetchImports(), fetchReferenceData()]);
  }, [fetchImports, fetchReferenceData]);

  // Lật trang phiếu nhập chỉ gọi lại đúng một API.
  useEffect(() => {
    fetchImports();
  }, [fetchImports, branchVersion]);

  // Dữ liệu tra cứu chỉ tải khi vào trang hoặc đổi chi nhánh.
  useEffect(() => {
    fetchReferenceData();
  }, [fetchReferenceData, branchVersion]);


  const handleImportStock = async (values: any) => {
    const ingredient_id = values.ingredient_id || formData.ingredient_id;
    const quantity = values.quantity || formData.quantity;
    const unit_id = values.unit_id || formData.unit_id;
    const import_price = values.import_price || formData.import_price;

    if (!ingredient_id) {
      message.error("Vui lòng chọn nguyên liệu");
      return;
    }
    if (!quantity || Number(quantity) <= 0) {
      message.error("Số lượng phải lớn hơn 0");
      return;
    }
    if (!unit_id) {
      message.error("Vui lòng chọn đơn vị");
      return;
    }
    if (!import_price || Number(import_price) < 0) {
      message.error("Giá nhập không hợp lệ");
      return;
    }

    try {
      setLoading(true);
      await inventoryImportAPI.create({
        ingredient_id,
        quantity: Number(quantity),
        unit_id,
        import_price: Number(import_price)
      });
      message.success("Nhập kho thành công!");
      setFormData({ ingredient_id: 0, quantity: "", unit_id: 0, import_price: "" });
      setShowModal(false);
      await fetchData();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi nhập kho").message, 6);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteImport = async (id: number) => {
    try {
      await inventoryImportAPI.delete(id);
      message.success("Xóa phiếu nhập thành công!");
      await fetchData();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi xóa phiếu nhập").message, 6);
    }
  };

  const handleImportMaterialStock = async (values: any) => {
    const packaging_material_id = values.packaging_material_id || materialImportData.packaging_material_id;
    const quantity = values.quantity || materialImportData.quantity;
    const unit_id = values.unit_id || materialImportData.unit_id;
    const import_price = values.import_price || materialImportData.import_price;

    if (!packaging_material_id) {
      message.error("Vui lòng chọn vật tư");
      return;
    }
    if (!quantity || Number(quantity) <= 0) {
      message.error("Số lượng phải lớn hơn 0");
      return;
    }
    if (!unit_id) {
      message.error("Vui lòng chọn đơn vị");
      return;
    }
    if (!import_price || Number(import_price) < 0) {
      message.error("Giá nhập không hợp lệ");
      return;
    }

    try {
      setMaterialImportLoading(true);
      await packagingMaterialImportAPI.create({
        packaging_material_id,
        quantity: Number(quantity),
        unit_id,
        import_price: Number(import_price)
      });
      message.success("Nhập kho vật tư thành công!");
      setMaterialImportData({ packaging_material_id: 0, quantity: "", unit_id: 0, import_price: "" });
      setShowMaterialImportModal(false);
      await fetchData();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi nhập kho vật tư").message, 6);
    } finally {
      setMaterialImportLoading(false);
    }
  };

  const handleDeleteMaterialImport = async (id: number) => {
    try {
      await packagingMaterialImportAPI.delete(id);
      message.success("Xóa phiếu nhập thành công!");
      await fetchData();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi xóa phiếu nhập").message, 6);
    }
  };

  const handleAdjustStock = async (values: any) => {
    try {
      setLoading(true);
      await inventoryLogAPI.create({
        ingredient_id: values.ingredient_id,
        change_type: 'adjust',
        quantity: Number(values.quantity),
        note: values.note,
      });
      message.success("Đã điều chỉnh tồn kho!");
      setShowAdjustModal(false);
      await fetchData();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi điều chỉnh tồn kho").message, 6);
    } finally {
      setLoading(false);
    }
  };

  // Debounced live preview whenever the variant or quantity in the packaging form changes
  useEffect(() => {
    if (!showPackModal || !packVariantId || !packQuantity || packQuantity <= 0) {
      setPackPreview(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        setPackPreviewLoading(true);
        const plan = await packagingBatchAPI.preview({ product_variant_id: packVariantId, quantity: packQuantity });
        setPackPreview(plan);
      } catch (err: any) {
        setPackPreview(null);
        message.error(describeApiError(err, "Không tính được nguyên liệu cần dùng").message, 6);
      } finally {
        setPackPreviewLoading(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [showPackModal, packVariantId, packQuantity]);

  const handleOpenPackModal = () => {
    packForm.resetFields();
    setPackVariantId(undefined);
    setPackQuantity(undefined);
    setPackPreview(null);
    setPackMaterialLines([]);
    setPackSelectedMaterial(undefined);
    setPackSelectedMaterialQty(1);
    setShowPackModal(true);
  };

  const addPackMaterialLine = () => {
    if (!packSelectedMaterial) {
      message.error("Vui lòng chọn vật tư");
      return;
    }
    const mat = materials.find(m => m.id === packSelectedMaterial);
    if (!mat) return;
    const existing = packMaterialLines.find(l => l.packaging_material_id === packSelectedMaterial);
    if (existing) {
      setPackMaterialLines(packMaterialLines.map(l =>
        l.packaging_material_id === packSelectedMaterial ? { ...l, quantity: l.quantity + packSelectedMaterialQty } : l
      ));
    } else {
      setPackMaterialLines([...packMaterialLines, {
        packaging_material_id: mat.id,
        name: mat.name,
        unit_symbol: mat.unit_symbol,
        quantity: packSelectedMaterialQty,
      }]);
    }
    setPackSelectedMaterial(undefined);
    setPackSelectedMaterialQty(1);
  };

  const handleCreatePackagingBatch = async () => {
    if (!packVariantId || !packQuantity || packQuantity <= 0) {
      message.error("Vui lòng chọn sản phẩm và số lượng túi");
      return;
    }
    if (packPreview && !packPreview.sufficient) {
      message.error("Kho không đủ nguyên liệu để đóng gói số lượng này");
      return;
    }
    try {
      setPackSubmitting(true);
      await packagingBatchAPI.create({
        product_variant_id: packVariantId,
        quantity: packQuantity,
        packaging_materials: packMaterialLines.map(l => ({ packaging_material_id: l.packaging_material_id, quantity: l.quantity })),
      });
      message.success("Đóng gói thành công!");
      setShowPackModal(false);
      await fetchData();
    } catch (err: any) {
      const backendMessage = err?.response?.data?.error;
      const insufficient = err?.response?.data?.insufficient;
      if (insufficient?.length) {
        message.error(`${backendMessage} (còn ${insufficient[0].stock_quantity}, cần ${insufficient[0].needed_quantity} - ${insufficient[0].ingredient_name})`);
      } else {
        message.error(backendMessage || describeApiError(err, "Lỗi khi đóng gói sản phẩm").message, 6);
      }
    } finally {
      setPackSubmitting(false);
    }
  };

  const handleDeletePackagingBatch = async (batch: PackagingBatch) => {
    try {
      await packagingBatchAPI.delete(batch.id);
      message.success("Đã xóa lô đóng gói!");
      await fetchData();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi xóa lô đóng gói").message, 6);
    }
  };

  const handleOpenIngredientPackModal = () => {
    ingredientPackForm.resetFields();
    setShowIngredientPackModal(true);
  };

  const handleCreateIngredientPackagingBatch = async (values: any) => {
    try {
      setIngredientPackSubmitting(true);
      await ingredientPackagingBatchAPI.create({
        ingredient_id: values.ingredient_id,
        quantity: Number(values.quantity),
        quantity_per_pack: Number(values.quantity_per_pack),
        unit_id: values.unit_id,
      });
      message.success("Đóng gói nguyên liệu thành công!");
      setShowIngredientPackModal(false);
      await fetchData();
    } catch (err: any) {
      const backendMessage = err?.response?.data?.error;
      const insufficient = err?.response?.data?.insufficient;
      if (insufficient?.length) {
        message.error(`${backendMessage} (còn ${insufficient[0].stock_quantity}, cần ${insufficient[0].needed_quantity})`);
      } else {
        message.error(backendMessage || describeApiError(err, "Lỗi khi đóng gói nguyên liệu").message, 6);
      }
    } finally {
      setIngredientPackSubmitting(false);
    }
  };

  const handleDeleteIngredientPackagingBatch = async (batch: IngredientPackagingBatch) => {
    try {
      await ingredientPackagingBatchAPI.delete(batch.id);
      message.success("Đã xóa lô đóng gói nguyên liệu!");
      await fetchData();
    } catch (err: any) {
      message.error(describeApiError(err, "Lỗi khi xóa lô đóng gói nguyên liệu").message, 6);
    }
  };

  // Group ingredient packaging batches by ingredient for the summary table
  const ingredientPackagingSummary = Object.values(
    ingredientPackagingBatches.reduce((acc: Record<number, { batch: IngredientPackagingBatch; batches: IngredientPackagingBatch[] }>, batch) => {
      if (!acc[batch.ingredient_id]) {
        acc[batch.ingredient_id] = { batch, batches: [] };
      }
      acc[batch.ingredient_id].batches.push(batch);
      return acc;
    }, {})
  ).map(({ batch, batches }) => {
    const totalPackaged = batches.reduce((s, b) => s + b.quantity, 0);
    const remaining = batches.filter(b => b.status === 'active').reduce((s, b) => s + b.remaining_quantity, 0);
    const used = totalPackaged - remaining;
    const latestBatch = batches[0]; // already sorted created_at DESC from backend
    return {
      key: batch.ingredient_id,
      ingredient_id: batch.ingredient_id,
      ingredient_name: batch.ingredient_name,
      totalPackaged,
      remaining,
      used,
      latestUnitCost: latestBatch?.unit_cost || 0,
      latestPerPack: latestBatch?.quantity_per_pack || 0,
      unitSymbol: latestBatch?.unit_symbol,
      batches,
    };
  });

  // Group packaging batches by variant for the summary table
  const packagingSummary = Object.values(
    packagingBatches.reduce((acc: Record<number, { variant: PackagingBatch; batches: PackagingBatch[] }>, batch) => {
      if (!acc[batch.product_variant_id]) {
        acc[batch.product_variant_id] = { variant: batch, batches: [] };
      }
      acc[batch.product_variant_id].batches.push(batch);
      return acc;
    }, {})
  ).map(({ variant, batches }) => {
    const totalPackaged = batches.reduce((s, b) => s + b.quantity, 0);
    const remaining = batches.filter(b => b.status === 'active').reduce((s, b) => s + b.remaining_quantity, 0);
    const used = totalPackaged - remaining;
    const latestBatch = batches[0]; // already sorted created_at DESC from backend
    return {
      key: variant.product_variant_id,
      product_variant_id: variant.product_variant_id,
      product_name: variant.product_name,
      variant_name: variant.variant_name,
      totalPackaged,
      remaining,
      used,
      latestUnitCost: latestBatch?.unit_cost || 0,
      batches,
    };
  });

  const filteredPackagingSummary = packagingSummary.filter((row) => {
    if (!packagingSearch.trim()) return true;
    const q = packagingSearch.trim().toLowerCase();
    return `${row.product_name || ''} ${row.variant_name || ''}`.toLowerCase().includes(q);
  });

  const filteredIngredientPackagingSummary = ingredientPackagingSummary.filter((row) => {
    if (!ingredientPackagingSearch.trim()) return true;
    return (row.ingredient_name || '').toLowerCase().includes(ingredientPackagingSearch.trim().toLowerCase());
  });

  // Group variants by product for the packaging Select's optGroup
  const variantsByProduct = variants.reduce((acc: Record<string, ProductVariant[]>, v) => {
    const key = v.product_name || `Sản phẩm #${v.product_id}`;
    if (!acc[key]) acc[key] = [];
    acc[key].push(v);
    return acc;
  }, {});

  const filteredLogs = logs.filter(l => {
    if (logIngredientFilter && l.ingredient_id !== logIngredientFilter) return false;
    if (logTypeFilter && l.change_type !== logTypeFilter) return false;
    return true;
  });

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', rowGap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ fontSize: '24px', fontWeight: 'bold' }}>Quản lý kho</h2>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={handleReloadPage}>
            Tải lại
          </Button>
        </Space>
      </div>

      <Tabs
        defaultActiveKey="import"
        items={[
          {
            key: "import",
            label: "Nhập kho nguyên liệu chế biến",
            children: (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      setFormData({ ingredient_id: 0, quantity: "", unit_id: 0, import_price: "" });
                      setShowModal(true);
                    }}
                  >
                    Nhập kho
                  </Button>
                </div>
                <Table
                  columns={columns}
                  dataSource={imports}
                  rowKey="id"
                  loading={loading}
                  scroll={{ x: 'max-content' }}
                  locale={{ emptyText: 'Chưa có phiếu nhập kho nào. Bấm "Nhập kho" để ghi phiếu đầu tiên.' }}
                  pagination={{
                    current: importsPage,
                    pageSize: importsPageSize,
                    total: importsTotal,
                    showSizeChanger: true,
                    pageSizeOptions: [20, 50, 100],
                    showTotal: (total, range) => `${range[0]}–${range[1]} trên tổng ${total} phiếu`,
                    onChange: (nextPage, nextSize) => {
                      setImportsPage(nextPage);
                      if (nextSize !== importsPageSize) setImportsPageSize(nextSize);
                    },
                  }}
                />
              </>
            ),
          },
          {
            key: "material-import",
            label: "Nhập kho nguyên liệu vật tư",
            children: (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      setMaterialImportData({ packaging_material_id: 0, quantity: "", unit_id: 0, import_price: "" });
                      setShowMaterialImportModal(true);
                    }}
                  >
                    Nhập kho
                  </Button>
                </div>
                <Table
                  columns={materialImportColumns}
                  dataSource={materialImports}
                  rowKey="id"
                  loading={loading}
                  pagination={{ pageSize: 10 }}
                  locale={{ emptyText: "Chưa có phiếu nhập vật tư nào" }}
                
                  scroll={{ x: 'max-content' }}
                  />
              </>
            ),
          },
          {
            key: "history",
            label: "Lịch sử tồn kho",
            children: (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
                  <Space wrap>
                    <Select
                      allowClear
                      placeholder="Lọc theo nguyên liệu"
                      style={{ width: 220 }}
                      value={logIngredientFilter}
                      onChange={(v) => setLogIngredientFilter(v)}
                      showSearch
                      optionFilterProp="children"
                    >
                      {ingredients.map(ing => (
                        <Select.Option key={ing.id} value={ing.id}>{ing.name}</Select.Option>
                      ))}
                    </Select>
                    <Select
                      allowClear
                      placeholder="Lọc theo loại biến động"
                      style={{ width: 200 }}
                      value={logTypeFilter}
                      onChange={(v) => setLogTypeFilter(v)}
                    >
                      <Select.Option value="import">Nhập kho</Select.Option>
                      <Select.Option value="export">Xuất kho (bán hàng)</Select.Option>
                      <Select.Option value="adjust">Điều chỉnh</Select.Option>
                    </Select>
                  </Space>
                  <Button
                    type="primary"
                    icon={<SwapOutlined />}
                    onClick={() => setShowAdjustModal(true)}
                  >
                    Điều chỉnh kho
                  </Button>
                </div>
                <Table
                  columns={logColumns}
                  dataSource={filteredLogs}
                  rowKey="id"
                  loading={loading}
                  pagination={{ pageSize: 15 }}
                  locale={{ emptyText: "Chưa có lịch sử biến động kho" }}
                
                  scroll={{ x: 'max-content' }}
                  />
              </>
            ),
          },
          {
            key: "packaging",
            label: "Kho đóng gói",
            children: (
              <Tabs
                defaultActiveKey="by-dish"
                items={[
                  {
                    key: "by-dish",
                    label: "Đóng gói theo món",
                    children: (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 12 }}>
                  <Input
                    placeholder="Tìm kiếm theo tên sản phẩm, biến thể..."
                    prefix={<SearchOutlined style={{ color: '#9ca3af' }} />}
                    value={packagingSearch}
                    onChange={(e) => setPackagingSearch(e.target.value)}
                    allowClear
                    style={{ width: 320, borderRadius: 10 }}
                  />
                  <Button
                    type="primary"
                    icon={<InboxOutlined />}
                    onClick={handleOpenPackModal}
                  >
                    Đóng gói sản phẩm
                  </Button>
                </div>
                <Table
                  rowKey="key"
                  dataSource={filteredPackagingSummary}
                  loading={loading}
                  pagination={false}
                  locale={{ emptyText: "Chưa có túi đóng gói nào" }}
                  columns={[
                    {
                      title: 'Sản phẩm — Biến thể',
                      key: 'name',
                      render: (_: any, record: any) => (
                        <span style={{ fontWeight: 600 }}>{record.product_name} — {record.variant_name}</span>
                      ),
                    },
                    { title: 'Tổng túi', dataIndex: 'totalPackaged', key: 'totalPackaged' },
                    {
                      title: 'Có sẵn',
                      dataIndex: 'remaining',
                      key: 'remaining',
                      render: (v: number) => (
                        <span style={{ fontWeight: 700, color: v > 0 ? '#16a34a' : '#ef4444' }}>
                          {v > 0 ? `🟢 ${v}` : '🔴 Hết túi'}
                        </span>
                      ),
                    },
                    { title: 'Đã dùng', dataIndex: 'used', key: 'used' },
                    {
                      title: 'Giá vốn/túi gần nhất',
                      dataIndex: 'latestUnitCost',
                      key: 'latestUnitCost',
                      render: (v: number) => `${(v || 0).toLocaleString('vi-VN')}đ`,
                    },
                  ]}
                  expandable={{
                    expandedRowKeys: expandedPackagingRowKeys,
                    onExpandedRowsChange: (keys) => setExpandedPackagingRowKeys(Array.from(keys)),
                    expandIcon: ({ expanded, onExpand, record }) => (
                      <Button
                        type="text"
                        size="small"
                        icon={expanded ? <MinusOutlined /> : <PlusOutlined />}
                        onClick={(e) => { e.stopPropagation(); onExpand(record, e); }}
                        style={{ color: '#16a34a', padding: 0, width: 24, height: 24 }}
                      />
                    ),
                    expandedRowRender: (record: any) => (
                      <Table
                        size="small"
                        rowKey="id"
                        pagination={false}
                        dataSource={record.batches}
                        columns={[
                          { title: 'Mã lô', dataIndex: 'batch_code', key: 'batch_code' },
                          {
                            title: 'Ngày đóng',
                            dataIndex: 'created_at',
                            key: 'created_at',
                            render: (d: string) => d ? new Date(d).toLocaleString('vi-VN') : '—',
                          },
                          { title: 'Số lượng', dataIndex: 'quantity', key: 'quantity' },
                          { title: 'Còn lại', dataIndex: 'remaining_quantity', key: 'remaining_quantity' },
                          {
                            title: 'Giá vốn/túi',
                            dataIndex: 'unit_cost',
                            key: 'unit_cost',
                            render: (v: number) => `${(v || 0).toLocaleString('vi-VN')}đ`,
                          },
                          {
                            title: 'Trạng thái',
                            dataIndex: 'status',
                            key: 'status',
                            render: (s: string) => {
                              const cfg = PACKAGING_STATUS_LABELS[s] || { text: s, color: 'default' };
                              return <Tag color={cfg.color}>{cfg.text}</Tag>;
                            },
                          },
                          {
                            title: '',
                            key: 'action',
                            align: 'right' as const,
                            render: (_: any, batch: PackagingBatch) => (
                              <Button
                                size="small"
                                danger
                                icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                                disabled={batch.remaining_quantity !== batch.quantity}
                                title={batch.remaining_quantity !== batch.quantity ? 'Đã có đơn hàng dùng lô này' : 'Xóa lô'}
                                onClick={() => {
                                  Modal.confirm({
                                    title: 'Xác nhận xóa lô đóng gói',
                                    content: `Xóa lô ${batch.batch_code}? Nguyên liệu đã dùng sẽ được hoàn lại kho.`,
                                    okText: 'Xóa',
                                    cancelText: 'Hủy',
                                    onOk: () => handleDeletePackagingBatch(batch),
                                  });
                                }}
                              />
                            ),
                          },
                        ]}
                        scroll={{ x: 'max-content' }}
                      />
                    ),
                  }}
                />
              </>
                    ),
                  },
                  {
                    key: "by-ingredient",
                    label: "Đóng gói theo nguyên liệu",
                    children: (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 12 }}>
                          <Input
                            placeholder="Tìm kiếm theo tên nguyên liệu..."
                            prefix={<SearchOutlined style={{ color: '#9ca3af' }} />}
                            value={ingredientPackagingSearch}
                            onChange={(e) => setIngredientPackagingSearch(e.target.value)}
                            allowClear
                            style={{ width: 320, borderRadius: 10 }}
                          />
                          <Button
                            type="primary"
                            icon={<InboxOutlined />}
                            onClick={handleOpenIngredientPackModal}
                          >
                            Đóng gói nguyên liệu
                          </Button>
                        </div>
                        <Table
                          rowKey="key"
                          dataSource={filteredIngredientPackagingSummary}
                          loading={loading}
                          pagination={false}
                          locale={{ emptyText: "Chưa có gói nguyên liệu nào" }}
                          columns={[
                            {
                              title: 'Nguyên liệu',
                              dataIndex: 'ingredient_name',
                              key: 'ingredient_name',
                              render: (v: string) => <span style={{ fontWeight: 600 }}>{v}</span>,
                            },
                            { title: 'Tổng gói', dataIndex: 'totalPackaged', key: 'totalPackaged' },
                            {
                              title: 'Có sẵn',
                              dataIndex: 'remaining',
                              key: 'remaining',
                              render: (v: number) => (
                                <span style={{ fontWeight: 700, color: v > 0 ? '#16a34a' : '#ef4444' }}>
                                  {v > 0 ? `🟢 ${v}` : '🔴 Hết gói'}
                                </span>
                              ),
                            },
                            { title: 'Đã dùng', dataIndex: 'used', key: 'used' },
                            {
                              title: 'Định lượng/gói',
                              key: 'per_pack',
                              render: (_: any, record: any) => `${record.latestPerPack} ${record.unitSymbol || ''}`,
                            },
                            {
                              title: 'Giá vốn/gói gần nhất',
                              dataIndex: 'latestUnitCost',
                              key: 'latestUnitCost',
                              render: (v: number) => `${(v || 0).toLocaleString('vi-VN')}đ`,
                            },
                          ]}
                          expandable={{
                            expandedRowKeys: expandedIngredientPackagingRowKeys,
                            onExpandedRowsChange: (keys) => setExpandedIngredientPackagingRowKeys(Array.from(keys)),
                            expandIcon: ({ expanded, onExpand, record }) => (
                              <Button
                                type="text"
                                size="small"
                                icon={expanded ? <MinusOutlined /> : <PlusOutlined />}
                                onClick={(e) => { e.stopPropagation(); onExpand(record, e); }}
                                style={{ color: '#16a34a', padding: 0, width: 24, height: 24 }}
                              />
                            ),
                            expandedRowRender: (record: any) => (
                              <Table
                                size="small"
                                rowKey="id"
                                pagination={false}
                                dataSource={record.batches}
                                columns={[
                                  { title: 'Mã lô', dataIndex: 'batch_code', key: 'batch_code' },
                                  {
                                    title: 'Ngày đóng',
                                    dataIndex: 'packaged_at',
                                    key: 'packaged_at',
                                    render: (d: string) => d ? new Date(d).toLocaleString('vi-VN') : '—',
                                  },
                                  {
                                    title: 'Định lượng/gói',
                                    key: 'per_pack',
                                    render: (_: any, b: IngredientPackagingBatch) => `${b.quantity_per_pack} ${b.unit_symbol || ''}`,
                                  },
                                  { title: 'Số lượng', dataIndex: 'quantity', key: 'quantity' },
                                  { title: 'Còn lại', dataIndex: 'remaining_quantity', key: 'remaining_quantity' },
                                  {
                                    title: 'Giá vốn/gói',
                                    dataIndex: 'unit_cost',
                                    key: 'unit_cost',
                                    render: (v: number) => `${(v || 0).toLocaleString('vi-VN')}đ`,
                                  },
                                  {
                                    title: 'Trạng thái',
                                    dataIndex: 'status',
                                    key: 'status',
                                    render: (s: string) => {
                                      const cfg = PACKAGING_STATUS_LABELS[s] || { text: s, color: 'default' };
                                      return <Tag color={cfg.color}>{cfg.text}</Tag>;
                                    },
                                  },
                                  {
                                    title: '',
                                    key: 'action',
                                    align: 'right' as const,
                                    render: (_: any, batch: IngredientPackagingBatch) => (
                                      <Button
                                        size="small"
                                        danger
                                        icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                                        disabled={batch.remaining_quantity !== batch.quantity}
                                        title={batch.remaining_quantity !== batch.quantity ? 'Đã có đơn hàng dùng lô này' : 'Xóa lô'}
                                        onClick={() => {
                                          Modal.confirm({
                                            title: 'Xác nhận xóa lô đóng gói',
                                            content: `Xóa lô ${batch.batch_code}? Nguyên liệu đã dùng sẽ được hoàn lại kho.`,
                                            okText: 'Xóa',
                                            cancelText: 'Hủy',
                                            onOk: () => handleDeleteIngredientPackagingBatch(batch),
                                          });
                                        }}
                                      />
                                    ),
                                  },
                                ]}
                                scroll={{ x: 'max-content' }}
                              />
                            ),
                          }}
                        />
                      </>
                    ),
                  },
                ]}
              />
            ),
          },
        ]}
      />

      <Modal
        title="Nhập kho nguyên liệu"
        open={showModal}
        onCancel={() => setShowModal(false)}
        footer={null}
      >
        <Form onFinish={handleImportStock} layout="vertical">
          <Form.Item
            label="Nguyên liệu"
            name="ingredient_id"
            rules={[{ required: true, message: 'Vui lòng chọn nguyên liệu' }]}
          >
            <Select placeholder="Chọn nguyên liệu" showSearch optionFilterProp="children">
              {ingredients.map(ing => (
                <Select.Option key={ing.id} value={ing.id}>
                  {ing.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            label="Số lượng"
            name="quantity"
            rules={[{ required: true, message: 'Vui lòng nhập số lượng' }]}
          >
            <InputNumber
              min={0}
              step={0.01}
              placeholder="Nhập số lượng"
              style={{ width: '100%' }}
            />
          </Form.Item>

          <Form.Item
            label="Đơn vị"
            name="unit_id"
            rules={[{ required: true, message: 'Vui lòng chọn đơn vị' }]}
          >
            <Select placeholder="Chọn đơn vị">
              {units.map(unit => (
                <Select.Option key={unit.id} value={unit.id}>
                  {unit.symbol}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            label="Giá nhập (₫ / đơn vị)"
            name="import_price"
            rules={[{ required: true, message: 'Vui lòng nhập giá nhập' }]}
          >
            <InputNumber
              min={0}
              step={0.01}
              placeholder="Nhập giá"
              style={{ width: '100%' }}
            />
          </Form.Item>

          <Form.Item>
            <Button type="primary" htmlType="submit" loading={loading}>
              Nhập kho
            </Button>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Nhập kho vật tư"
        open={showMaterialImportModal}
        onCancel={() => setShowMaterialImportModal(false)}
        footer={null}
        destroyOnClose
      >
        <Form onFinish={handleImportMaterialStock} layout="vertical">
          <Form.Item
            label="Vật tư"
            name="packaging_material_id"
            rules={[{ required: true, message: 'Vui lòng chọn vật tư' }]}
          >
            <Select placeholder="Chọn vật tư" showSearch optionFilterProp="children">
              {materials.map(m => (
                <Select.Option key={m.id} value={m.id}>
                  {m.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            label="Số lượng"
            name="quantity"
            rules={[{ required: true, message: 'Vui lòng nhập số lượng' }]}
          >
            <InputNumber
              min={0}
              step={0.01}
              placeholder="Nhập số lượng"
              style={{ width: '100%' }}
            />
          </Form.Item>

          <Form.Item
            label="Đơn vị"
            name="unit_id"
            rules={[{ required: true, message: 'Vui lòng chọn đơn vị' }]}
          >
            <Select placeholder="Chọn đơn vị">
              {units.map(unit => (
                <Select.Option key={unit.id} value={unit.id}>
                  {unit.symbol}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            label="Giá nhập (₫ / đơn vị)"
            name="import_price"
            rules={[{ required: true, message: 'Vui lòng nhập giá nhập' }]}
          >
            <InputNumber
              min={0}
              step={0.01}
              placeholder="Nhập giá"
              style={{ width: '100%' }}
            />
          </Form.Item>

          <Form.Item>
            <Button type="primary" htmlType="submit" loading={materialImportLoading}>
              Nhập kho
            </Button>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Điều chỉnh tồn kho"
        open={showAdjustModal}
        onCancel={() => setShowAdjustModal(false)}
        footer={null}
        destroyOnClose
      >
        <Form onFinish={handleAdjustStock} layout="vertical">
          <Form.Item
            label="Nguyên liệu"
            name="ingredient_id"
            rules={[{ required: true, message: 'Vui lòng chọn nguyên liệu' }]}
          >
            <Select placeholder="Chọn nguyên liệu" showSearch optionFilterProp="children">
              {ingredients.map(ing => (
                <Select.Option key={ing.id} value={ing.id}>
                  {ing.name} (tồn: {ing.stock_quantity})
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            label="Số lượng thay đổi"
            name="quantity"
            rules={[{ required: true, message: 'Vui lòng nhập số lượng' }]}
            extra="Nhập số dương để tăng tồn kho, số âm để giảm (ví dụ: hao hụt, kiểm kê thiếu)"
          >
            <InputNumber step={0.01} placeholder="Ví dụ: -5 hoặc 10" style={{ width: '100%' }} />
          </Form.Item>

          <Form.Item label="Ghi chú" name="note">
            <Input.TextArea rows={3} placeholder="Lý do điều chỉnh..." />
          </Form.Item>

          <Form.Item>
            <Button type="primary" htmlType="submit" loading={loading}>
              Xác nhận điều chỉnh
            </Button>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Đóng gói sản phẩm"
        open={showPackModal}
        onCancel={() => setShowPackModal(false)}
        footer={null}
        destroyOnClose
        width={520}
      >
        <Form form={packForm} layout="vertical" onFinish={handleCreatePackagingBatch}>
          <Form.Item label="Sản phẩm" name="product_variant_id" rules={[{ required: true, message: 'Vui lòng chọn sản phẩm' }]}>
            <Select
              placeholder="Chọn biến thể sản phẩm"
              showSearch
              filterOption={(input, option) => {
                // Search must match the product name too (only visible as the OptGroup
                // label, not inside each Option's own text), not just the variant label.
                const variant = variants.find(v => v.id === option?.value);
                const searchable = `${variant?.product_name || ''} ${variant?.name || ''} ${variant?.quantity || ''}`.toLowerCase();
                return searchable.includes(input.toLowerCase());
              }}
              onChange={(v) => setPackVariantId(v)}
            >
              {Object.entries(variantsByProduct).map(([productName, productVariants]) => (
                <OptGroup key={productName} label={productName}>
                  {productVariants.map(v => (
                    <Option key={v.id} value={v.id}>
                      {v.name}{v.quantity ? ` (${v.quantity}${v.unit_symbol || ''})` : ''}
                    </Option>
                  ))}
                </OptGroup>
              ))}
            </Select>
          </Form.Item>

          <Form.Item label="Số lượng túi" name="quantity" rules={[{ required: true, message: 'Vui lòng nhập số lượng túi' }]}>
            <InputNumber
              min={1}
              step={1}
              style={{ width: '100%' }}
              placeholder="Ví dụ: 10"
              onChange={(v) => setPackQuantity(v || undefined)}
            />
          </Form.Item>

          {packPreviewLoading && <div style={{ color: '#9ca3af', marginBottom: 12 }}>Đang tính nguyên liệu...</div>}

          {packPreview && !packPreviewLoading && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: 13, color: '#374151' }}>Nguyên liệu cần dùng</div>
              <div style={{ border: '1px solid #f3f4f6', borderRadius: 8, overflow: 'hidden' }}>
                {packPreview.items.map((item) => (
                  <div
                    key={item.ingredient_id}
                    style={{
                      display: 'flex', justifyContent: 'space-between', padding: '8px 12px',
                      borderBottom: '1px solid #f3f4f6', fontSize: 13,
                      backgroundColor: item.sufficient ? '#fff' : '#fef2f2',
                    }}
                  >
                    <span>{item.ingredient_name}</span>
                    <span style={{ color: item.sufficient ? '#374151' : '#ef4444', fontWeight: 500 }}>
                      {item.needed_total.toLocaleString('vi-VN')} {item.unit_symbol}
                      {!item.sufficient && ` (kho còn ${item.stock_quantity.toLocaleString('vi-VN')})`}
                    </span>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12, fontSize: 14 }}>
                <span style={{ fontWeight: 600 }}>Giá vốn/túi:</span>
                <span style={{ fontWeight: 700, color: '#16a34a' }}>{packPreview.unitCost.toLocaleString('vi-VN')}đ</span>
              </div>

              <Alert
                style={{ marginTop: 12 }}
                type={packPreview.sufficient ? 'success' : 'error'}
                showIcon
                message={packPreview.sufficient ? 'Kho nguyên liệu: ĐỦ' : 'Kho nguyên liệu không đủ'}
              />
            </div>
          )}

          <div style={{ border: '1px solid #d9d9d9', padding: 16, borderRadius: 6, marginBottom: 16 }}>
            <h4 style={{ marginTop: 0 }}>Vật tư đi kèm</h4>
            {packMaterialLines.map((line, index) => (
              <div key={index} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ flex: 1 }}>{line.name}</span>
                <InputNumber
                  min={0.01}
                  value={line.quantity}
                  onChange={(v) => {
                    const newLines = [...packMaterialLines];
                    newLines[index].quantity = v || 1;
                    setPackMaterialLines(newLines);
                  }}
                  style={{ width: 100 }}
                />
                <span>{line.unit_symbol}</span>
                <Button
                  type="link"
                  danger
                  onClick={() => setPackMaterialLines(packMaterialLines.filter((_, i) => i !== index))}
                >
                  Xóa
                </Button>
              </div>
            ))}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              <Select
                placeholder="Chọn vật tư"
                style={{ flex: 1, minWidth: 160 }}
                value={packSelectedMaterial}
                showSearch
                optionFilterProp="children"
                onChange={(v) => setPackSelectedMaterial(v)}
              >
                {materials.map((m) => (
                  <Select.Option key={m.id} value={m.id}>
                    {m.name} (còn {m.stock_quantity} {m.unit_symbol})
                  </Select.Option>
                ))}
              </Select>
              <InputNumber
                min={0.01}
                value={packSelectedMaterialQty}
                onChange={(v) => setPackSelectedMaterialQty(v || 1)}
                style={{ width: 100 }}
              />
              <Button onClick={addPackMaterialLine}>Thêm</Button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, paddingTop: 8, borderTop: '1px solid #f3f4f6' }}>
            <Button onClick={() => setShowPackModal(false)}>Hủy</Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={packSubmitting}
              disabled={!!packPreview && !packPreview.sufficient}
            >
              Xác nhận đóng gói
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title="Đóng gói nguyên liệu"
        open={showIngredientPackModal}
        onCancel={() => setShowIngredientPackModal(false)}
        footer={null}
        destroyOnClose
        width={480}
      >
        <Form form={ingredientPackForm} layout="vertical" onFinish={handleCreateIngredientPackagingBatch}>
          <Form.Item label="Nguyên liệu" name="ingredient_id" rules={[{ required: true, message: 'Vui lòng chọn nguyên liệu' }]}>
            <Select placeholder="Chọn nguyên liệu" showSearch optionFilterProp="children">
              {ingredients.map(ing => (
                <Select.Option key={ing.id} value={ing.id}>
                  {ing.name} (tồn: {ing.stock_quantity})
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item label="Định lượng mỗi gói" name="quantity_per_pack" rules={[{ required: true, message: 'Vui lòng nhập định lượng mỗi gói' }]}>
            <InputNumber min={0.01} step={0.01} style={{ width: '100%' }} placeholder="Ví dụ: 100" />
          </Form.Item>

          <Form.Item label="Đơn vị" name="unit_id" rules={[{ required: true, message: 'Vui lòng chọn đơn vị' }]}>
            <Select placeholder="Chọn đơn vị">
              {units.map(unit => (
                <Select.Option key={unit.id} value={unit.id}>
                  {unit.symbol}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item label="Số lượng gói" name="quantity" rules={[{ required: true, message: 'Vui lòng nhập số lượng gói' }]}>
            <InputNumber min={1} step={1} style={{ width: '100%' }} placeholder="Ví dụ: 5" />
          </Form.Item>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, paddingTop: 8, borderTop: '1px solid #f3f4f6' }}>
            <Button onClick={() => setShowIngredientPackModal(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={ingredientPackSubmitting}>
              Xác nhận đóng gói
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default Inventory;
