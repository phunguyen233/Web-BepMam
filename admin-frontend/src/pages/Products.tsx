import { useCallback, useEffect, useState, Key } from "react";
import { Table, Button, Modal, Form, Input, Select, Upload, Switch, message, InputNumber, Tooltip } from "antd";
import { UploadOutlined, EditOutlined, DeleteOutlined, PlusOutlined, MinusOutlined, AppstoreOutlined, ShoppingOutlined, InboxOutlined, SearchOutlined, TagsOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { productAPI, ProductPage } from "../api/productAPI";
import { productVariantAPI } from "../api/productVariantAPI";
import { categoryAPI, Category } from "../api/categoryAPI";
import { unitAPI, Unit } from "../api/unitAPI";
import { Product, ProductVariant } from "../types/Product";
import { useAuth } from "../contexts/AuthContext";
import useCurrentUser from "../hooks/useCurrentUser";
import { describeApiError } from "../api/axiosClient";

const { Option } = Select;

export default function Products() {
  // Nhân viên không xem giá vốn (đặt cạnh giá bán là ra ngay biên lợi nhuận).
  // Server đã cắt trường cost_price khỏi phản hồi; ẩn ở đây để không hiện cột trống.
  const { isStaff } = useCurrentUser();

  // Product states
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  // Từ khoá đã "hãm" lại - gọi API theo từng phím gõ là hàng chục lượt truy vấn vô ích.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const [summary, setSummary] = useState<ProductPage['summary'] | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [formData, setFormData] = useState<Product>({
    name: "",
    price: 0,
    cost_price: 0,
    description: "",
    image_url: "",
    category_id: undefined,
    is_active: true,
    image_base64: "",
  });
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [units, setUnits] = useState<Unit[]>([]);
  const [form] = Form.useForm();

  // Variant states
  const [expandedRowKeys, setExpandedRowKeys] = useState<Key[]>([]);
  const [showVariantForm, setShowVariantForm] = useState(false);
  const [editingVariant, setEditingVariant] = useState<ProductVariant | null>(null);
  const [variantProductId, setVariantProductId] = useState<number | null>(null);
  const [variantSubmitting, setVariantSubmitting] = useState(false);
  const [variantForm] = Form.useForm();

  // Lấy danh sách sản phẩm
  // Chỉ tải về đúng trang đang xem, đã lọc sẵn ở server - thay cho việc kéo toàn
  // bộ danh mục sản phẩm (kèm mọi biến thể) về rồi lọc bằng JavaScript.
  const fetchProducts = useCallback(async () => {
    try {
      setLoading(true);
      const result = await productAPI.getPage({
        page,
        limit: pageSize,
        search: debouncedSearch || undefined,
        active: filterStatus === 'all' ? undefined : filterStatus === 'active',
      });
      setProducts(result.data);
      setTotalCount(result.total);
      setSummary(result.summary);
    } catch (error: any) {
      console.error("Lỗi khi lấy sản phẩm:", error);
      message.error(describeApiError(error, "Lỗi khi lấy danh sách sản phẩm, vui lòng thử tải lại trang.").message, 6);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch, filterStatus]);

  // Lấy danh sách phân loại
  const fetchCategories = async () => {
    try {
      setCategoriesLoading(true);
      const data = await categoryAPI.getAll();
      setCategories(data);
    } catch (error: any) {
      console.error("Lỗi khi lấy phân loại:", error);
      message.error(describeApiError(error, "Lỗi khi lấy danh sách phân loại, vui lòng thử tải lại trang.").message, 6);
    } finally {
      setCategoriesLoading(false);
    }
  };

  const fetchUnits = async () => {
    try {
      const data = await unitAPI.getAll();
      setUnits(data || []);
    } catch (error: any) {
      console.error("Lỗi khi lấy đơn vị:", error);
      message.error(describeApiError(error, "Lỗi khi lấy danh sách đơn vị, vui lòng thử tải lại trang.").message, 6);
    }
  };

  // Đổi chi nhánh trên Header sẽ tăng branchVersion, kéo theo lần fetch lại
  // dữ liệu của trang này - thay cho việc nạp lại toàn bộ ứng dụng như trước.
  const { branchVersion } = useAuth();

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Đổi bộ lọc thì quay về trang 1, nếu không người dùng đang ở trang 5 rồi lọc
  // lại sẽ thấy bảng trống dù kết quả có dữ liệu.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, filterStatus, branchVersion]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts, branchVersion]);

  useEffect(() => {
    fetchCategories();
    fetchUnits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchVersion]);

  // ===== Product Functions =====
  const handleAddProductClick = () => {
    setEditingProductId(null);
    const newForm = {
      name: "",
      price: 0,
      cost_price: 0,
      description: "",
      image_url: "",
      category_id: undefined,
      is_active: true,
    };
    setFormData(newForm as Product);
    form.resetFields();
    form.setFieldsValue(newForm);
    setPreview(null);
    setShowProductForm(true);
  };

  const handleEditProductClick = (product: Product) => {
    setEditingProductId(product.id || null);
    setFormData(product);
    form.setFieldsValue(product);
    setPreview(product.image_url || null);
    setShowProductForm(true);
  };

  const handleDeleteProduct = async (id: number) => {
    try {
      await productAPI.delete(id);
      message.success("Xóa sản phẩm thành công!");
      fetchProducts();
    } catch (error: any) {
      console.error("Lỗi khi xóa sản phẩm:", error);
      const backendMessage = error?.response?.data?.error;

      if (error?.response?.status === 409) {
        Modal.confirm({
          title: "Không thể xóa sản phẩm",
          content: backendMessage || "Sản phẩm đã được sử dụng trong đơn hàng nên không thể xóa. Bạn có muốn ẩn sản phẩm này thay vào đó không?",
          okText: "Ẩn sản phẩm",
          cancelText: "Đóng",
          onOk: async () => {
            try {
              await productAPI.toggle(id);
              message.success("Đã ẩn sản phẩm!");
              fetchProducts();
            } catch (toggleError: any) {
              console.error("Lỗi khi ẩn sản phẩm:", toggleError);
              message.error(describeApiError(toggleError, "Lỗi khi ẩn sản phẩm, vui lòng thử lại.").message, 6);
            }
          },
        });
        return;
      }

      message.error(backendMessage || describeApiError(error, "Lỗi khi xóa sản phẩm!").message, 6);
    }
  };

  const handleProductSubmit = async (values: any) => {
    try {
      setUploading(true);
      const productData = {
        ...formData,
        ...values,
        price: Number(values.price),
        cost_price: Number(values.cost_price || 0),
        is_active: values.is_active !== false,
        image_base64: formData.image_base64,
      };

      if (editingProductId) {
        if (formData.image_base64) {
          await productAPI.updateWithImage(editingProductId, productData);
        } else {
          await productAPI.update(editingProductId, productData);
        }
        message.success("Cập nhật sản phẩm thành công!");
      } else {
        if (formData.image_base64) {
          await productAPI.createWithImage(productData);
        } else {
          await productAPI.create(productData);
        }
        message.success("Thêm sản phẩm thành công!");
      }

      setShowProductForm(false);
      setFormData({
        name: "",
        price: 0,
        cost_price: 0,
        description: "",
        image_url: "",
        category_id: undefined,
        is_active: true,
        image_base64: "",
      });
      setPreview(null);
      fetchProducts();
    } catch (error: any) {
      console.error("Lỗi khi lưu sản phẩm:", error);
      message.error(describeApiError(error, "Lỗi khi lưu sản phẩm, vui lòng thử lại.").message, 6);
    } finally {
      setUploading(false);
    }
  };

  // ===== Variant Functions =====
  const handleAddVariantClick = (product: Product) => {
    setEditingVariant(null);
    setVariantProductId(product.id || null);
    variantForm.resetFields();
    variantForm.setFieldsValue({ name: "", quantity: undefined, unit_id: undefined, price: product.price, cost_price: product.cost_price, is_active: true });
    setShowVariantForm(true);
  };

  const handleEditVariantClick = (variant: ProductVariant) => {
    setEditingVariant(variant);
    setVariantProductId(variant.product_id);
    variantForm.setFieldsValue(variant);
    setShowVariantForm(true);
  };

  const handleToggleVariant = async (variant: ProductVariant) => {
    try {
      await productVariantAPI.toggle(variant.id!);
      fetchProducts();
    } catch (error: any) {
      console.error("Lỗi khi đổi trạng thái biến thể:", error);
      message.error(describeApiError(error, "Lỗi khi đổi trạng thái biến thể, vui lòng thử lại.").message, 6);
    }
  };

  const handleDeleteVariant = async (variant: ProductVariant) => {
    try {
      await productVariantAPI.delete(variant.id!);
      message.success("Xóa biến thể thành công!");
      fetchProducts();
    } catch (error: any) {
      console.error("Lỗi khi xóa biến thể:", error);
      const backendMessage = error?.response?.data?.error;

      if (error?.response?.status === 409) {
        Modal.confirm({
          title: "Không thể xóa biến thể",
          content: backendMessage || "Biến thể đã được sử dụng trong đơn hàng nên không thể xóa. Bạn có muốn ẩn biến thể này thay vào đó không?",
          okText: "Ẩn biến thể",
          cancelText: "Đóng",
          onOk: async () => {
            try {
              await productVariantAPI.toggle(variant.id!);
              message.success("Đã ẩn biến thể!");
              fetchProducts();
            } catch (toggleError: any) {
              console.error("Lỗi khi ẩn biến thể:", toggleError);
              message.error(describeApiError(toggleError, "Lỗi khi ẩn biến thể, vui lòng thử lại.").message, 6);
            }
          },
        });
        return;
      }

      message.error(backendMessage || describeApiError(error, "Lỗi khi xóa biến thể!").message, 6);
    }
  };

  const handleVariantSubmit = async (values: any) => {
    try {
      setVariantSubmitting(true);
      const payload = {
        product_id: variantProductId!,
        name: values.name,
        quantity: values.quantity || null,
        unit_id: values.unit_id || null,
        price: Number(values.price),
        cost_price: Number(values.cost_price || 0),
        is_active: values.is_active !== false,
      };

      if (editingVariant) {
        await productVariantAPI.update(editingVariant.id!, payload);
        message.success("Cập nhật biến thể thành công!");
      } else {
        await productVariantAPI.create(payload);
        message.success("Thêm biến thể thành công!");
      }

      setShowVariantForm(false);
      setEditingVariant(null);
      fetchProducts();
    } catch (error: any) {
      console.error("Lỗi khi lưu biến thể:", error);
      message.error(describeApiError(error, "Lỗi khi lưu biến thể!").message, 6);
    } finally {
      setVariantSubmitting(false);
    }
  };

  // Get category name by id
  const getCategoryName = (categoryId: number | undefined) => {
    const category = categories.find(c => c.id === categoryId);
    return category?.name || "Không phân loại";
  };

  const getCategoryColor = (categoryId: number | undefined) => {
    if (!categoryId) return { bg: '#f3f4f6', color: '#4b5563' };
    const colors = [
      { bg: '#ffedd5', color: '#ea580c' },
      { bg: '#dcfce7', color: '#16a34a' },
      { bg: '#dbeafe', color: '#2563eb' },
      { bg: '#f3e8ff', color: '#9333ea' },
      { bg: '#fce7f3', color: '#db2777' }
    ];
    return colors[categoryId % colors.length];
  };

  const formatPrice = (price: number) => `${price.toLocaleString("vi-VN")}đ`;

  const getPriceRangeLabel = (product: Product) => {
    const variants = product.variants || [];
    if (variants.length === 0) return formatPrice(product.price);
    const prices = variants.map(v => v.price);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return min === max ? formatPrice(min) : `${formatPrice(min)} - ${formatPrice(max)}`;
  };

  // Server đã lọc sẵn theo từ khoá và trạng thái hiển thị.
  const filteredProducts = products;

  const columns = [
    {
      title: 'Sản phẩm',
      dataIndex: 'name',
      key: 'name',
      render: (text: string, record: Product) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '8px 0' }}>
          <div
            style={{
              width: 60, height: 60, minWidth: 60, minHeight: 60,
              backgroundColor: '#f9fafb', borderRadius: 12,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: '1px solid #f3f4f6', padding: 6, boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
            }}
          >
            {record.image_url ? (
               <img
                 src={record.image_url}
                 alt={text}
                 style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: 8 }}
               />
            ) : (
               <div style={{ color: '#d1d5db', fontSize: 20 }}>📦</div>
            )}
          </div>
          <div>
            <div style={{ fontWeight: 'bold', color: '#1f2937', fontSize: 15 }}>{text}</div>
            <div style={{ fontSize: 12, color: '#6b7280', marginTop: 4, textTransform: 'uppercase', fontWeight: 500 }}>
              {record.product_code || `SP00${record.id}`}
            </div>
          </div>
        </div>
      ),
    },
    {
      title: 'Danh mục',
      dataIndex: 'category_id',
      key: 'category_id',
      render: (categoryId: number) => {
         const name = getCategoryName(categoryId);
         const colorInfo = getCategoryColor(categoryId);
         return (
           <span style={{
             backgroundColor: colorInfo.bg, color: colorInfo.color,
             padding: '4px 12px', borderRadius: 6, fontSize: 13, fontWeight: 500
           }}>
             {name}
           </span>
         );
      },
    },
    {
      title: 'Giá bán',
      key: 'price_range',
      render: (_: any, record: Product) => (
        <div>
          <span style={{ fontWeight: 600, color: '#1f2937', fontSize: 14 }}>
            {getPriceRangeLabel(record)}
          </span>
          <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 2 }}>
            {(record.variants?.length || 0)} biến thể
          </div>
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'is_active',
      key: 'is_active',
      align: 'center' as const,
      render: (isActive: boolean, record: Product) => (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, backgroundColor: isActive !== false ? '#f0fdf4' : '#fef2f2', padding: '6px 12px', borderRadius: 20 }}>
           <div style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: isActive !== false ? '#16a34a' : '#ef4444' }}></div>
           <span style={{ color: isActive !== false ? '#16a34a' : '#ef4444', fontSize: 13, fontWeight: 500 }}>
             {isActive !== false ? 'Đang bán' : 'Hết hàng'}
           </span>
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      align: 'center' as const,
      render: (_: any, record: Product) => (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <Button
            icon={<EditOutlined style={{ color: '#16a34a' }} />}
            onClick={() => handleEditProductClick(record)}
            style={{ width: 36, height: 36, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, border: '1px solid #bbf7d0', backgroundColor: '#f0fdf4' }}
          />

          <Button
            icon={<DeleteOutlined style={{ color: '#ef4444' }} />}
            onClick={() => {
              Modal.confirm({
                title: 'Xác nhận xóa',
                content: 'Bạn có chắc chắn muốn xóa sản phẩm này?',
                okText: 'Xóa',
                cancelText: 'Hủy',
                onOk: () => handleDeleteProduct(record.id || 0),
              });
            }}
            style={{ width: 36, height: 36, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, border: '1px solid #fecaca', backgroundColor: '#fef2f2' }}
          />
        </div>
      ),
    },
  ];

  // Bộ đếm lấy từ server nên tính trên TOÀN BỘ danh mục, không phải chỉ trang
  // đang xem - và cố ý bỏ qua bộ lọc trạng thái để chọn tab "Đang ẩn" vẫn thấy
  // được số "Đang bán".
  const activeCount = summary?.active ?? 0;
  // Số sản phẩm đang TẮT hiển thị trên thực đơn (is_active = false).
  // Không liên quan tới tồn kho - tồn kho nằm ở cấp nguyên liệu, xem trang Nguyên liệu.
  const hiddenCount = summary?.hidden ?? 0;
  const totalVariants = products.reduce((sum, p) => sum + (p.variants?.length || 0), 0);

  return (
    <div style={{ backgroundColor: '#fff', minHeight: '100vh', padding: 32, borderRadius: 16 }}>
      <style>{`
        .custom-product-table .ant-table-thead > tr > th {
          background: transparent !important;
          border-bottom: 1px solid #f3f4f6 !important;
          color: #4b5563 !important;
          font-weight: 600 !important;
          padding: 16px !important;
        }
        .custom-product-table .ant-table-tbody > tr > td {
          border-bottom: 1px dashed #f3f4f6 !important;
          padding: 16px !important;
        }
        .custom-variant-table .ant-table-thead > tr > th {
          background: #f9fafb !important;
          font-size: 12px !important;
          color: #6b7280 !important;
          padding: 10px 12px !important;
        }
        .custom-variant-table .ant-table-tbody > tr > td {
          padding: 10px 12px !important;
        }
      `}</style>

      {/* Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', rowGap: 16, alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 32 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 'bold', color: '#111', margin: 0 }}>Quản lý sản phẩm</h1>
          <div style={{ fontSize: 14, color: '#6b7280', marginTop: 4 }}>Thêm, sửa, xóa và quản lý tất cả sản phẩm cùng biến thể của cửa hàng</div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <Input
            placeholder="Tìm kiếm sản phẩm..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ width: 240, height: 40, borderRadius: 8 }}
            prefix={<SearchOutlined style={{ color: '#9ca3af' }} />}
          />

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={handleAddProductClick}
            style={{ backgroundColor: '#16a34a', height: 40, borderRadius: 8, fontWeight: 500, display: 'flex', alignItems: 'center', padding: '0 20px' }}
          >
            Thêm sản phẩm
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 24, marginBottom: 32 }}>
        {/* Card 1 */}
        <div style={{ backgroundColor: '#fff', padding: '16px 20px', borderRadius: 16, display: 'flex', alignItems: 'center', gap: 16, border: '1px solid #f3f4f6', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.02), 0 2px 4px -2px rgba(0,0,0,0.02)' }}>
           <div style={{ width: 40, height: 40, borderRadius: '50%', backgroundColor: '#f0fdf4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <AppstoreOutlined style={{ fontSize: 18, color: '#16a34a' }} />
           </div>
           <div>
              <div style={{ color: '#6b7280', fontSize: 13, fontWeight: 500, letterSpacing: '0.02em', textTransform: 'uppercase' }}>Tổng sản phẩm</div>
              <div style={{ color: '#111', fontSize: 24, fontWeight: 600, lineHeight: 1.1, marginTop: 4 }}>{products.length}</div>
           </div>
        </div>

        {/* Card 2 */}
        <div style={{ backgroundColor: '#fff', padding: '16px 20px', borderRadius: 16, display: 'flex', alignItems: 'center', gap: 16, border: '1px solid #f3f4f6', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.02), 0 2px 4px -2px rgba(0,0,0,0.02)' }}>
           <div style={{ width: 40, height: 40, borderRadius: '50%', backgroundColor: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ShoppingOutlined style={{ fontSize: 18, color: '#3b82f6' }} />
           </div>
           <div>
              <div style={{ color: '#6b7280', fontSize: 13, fontWeight: 500, letterSpacing: '0.02em', textTransform: 'uppercase' }}>Đang bán</div>
              <div style={{ color: '#111', fontSize: 24, fontWeight: 600, lineHeight: 1.1, marginTop: 4 }}>{activeCount}</div>
           </div>
        </div>

        {/* Card 3 */}
        <div style={{ backgroundColor: '#fff', padding: '16px 20px', borderRadius: 16, display: 'flex', alignItems: 'center', gap: 16, border: '1px solid #f3f4f6', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.02), 0 2px 4px -2px rgba(0,0,0,0.02)' }}>
           <div style={{ width: 40, height: 40, borderRadius: '50%', backgroundColor: '#fef2f2', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <InboxOutlined style={{ fontSize: 18, color: '#ef4444' }} />
           </div>
           <div>
              <div style={{ color: '#6b7280', fontSize: 13, fontWeight: 500, letterSpacing: '0.02em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 4 }}>
                Đang ẩn
                <Tooltip title="Sản phẩm đã tắt hiển thị nên khách không thấy trên web bán hàng. Đây KHÔNG phải số món hết nguyên liệu — tồn kho xem ở trang Nguyên liệu.">
                  <QuestionCircleOutlined style={{ color: '#cbd5e1', fontSize: 12 }} />
                </Tooltip>
              </div>
              <div style={{ color: '#111', fontSize: 24, fontWeight: 600, lineHeight: 1.1, marginTop: 4 }}>{hiddenCount}</div>
           </div>
        </div>

        {/* Card 4 */}
        <div style={{ backgroundColor: '#fff', padding: '16px 20px', borderRadius: 16, display: 'flex', alignItems: 'center', gap: 16, border: '1px solid #f3f4f6', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.02), 0 2px 4px -2px rgba(0,0,0,0.02)' }}>
           <div style={{ width: 40, height: 40, borderRadius: '50%', backgroundColor: '#f3e8ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <TagsOutlined style={{ fontSize: 18, color: '#9333ea' }} />
           </div>
           <div>
              <div style={{ color: '#6b7280', fontSize: 13, fontWeight: 500, letterSpacing: '0.02em', textTransform: 'uppercase' }}>Tổng biến thể</div>
              <div style={{ color: '#111', fontSize: 24, fontWeight: 600, lineHeight: 1.1, marginTop: 4 }}>{totalVariants}</div>
           </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 32, borderBottom: '1px solid #f3f4f6', marginBottom: 24 }}>
         <div onClick={() => setFilterStatus('all')} style={{ cursor: 'pointer', paddingBottom: 12, borderBottom: filterStatus === 'all' ? '2px solid #16a34a' : '2px solid transparent', color: filterStatus === 'all' ? '#16a34a' : '#6b7280', fontWeight: filterStatus === 'all' ? 600 : 500, fontSize: 14 }}>Tất cả ({products.length})</div>
         <div onClick={() => setFilterStatus('active')} style={{ cursor: 'pointer', paddingBottom: 12, borderBottom: filterStatus === 'active' ? '2px solid #16a34a' : '2px solid transparent', color: filterStatus === 'active' ? '#16a34a' : '#6b7280', fontWeight: filterStatus === 'active' ? 600 : 500, fontSize: 14 }}>Đang bán ({activeCount})</div>
         <div onClick={() => setFilterStatus('hidden')} style={{ cursor: 'pointer', paddingBottom: 12, borderBottom: filterStatus === 'hidden' ? '2px solid #16a34a' : '2px solid transparent', color: filterStatus === 'hidden' ? '#16a34a' : '#6b7280', fontWeight: filterStatus === 'hidden' ? 600 : 500, fontSize: 14 }}>Đang ẩn ({hiddenCount})</div>
      </div>

      <Table
        columns={columns}
        dataSource={filteredProducts}
        rowKey="id"
        loading={loading}
        rowSelection={{
           type: 'checkbox',
        }}
        pagination={{
           current: page,
           pageSize,
           total: totalCount,
           showSizeChanger: true,
           pageSizeOptions: [20, 50, 100],
           showTotal: (total, range) => `Hiển thị ${range[0]} - ${range[1]} trong ${total} sản phẩm`,
           className: "mt-8",
           position: ['bottomRight'],
           onChange: (nextPage, nextSize) => {
             setPage(nextPage);
             if (nextSize !== pageSize) setPageSize(nextSize);
           },
        }}
        locale={{ emptyText: debouncedSearch || filterStatus !== 'all'
          ? 'Không có sản phẩm nào khớp bộ lọc. Thử xoá từ khoá tìm kiếm hoặc chọn lại tab.'
          : 'Chưa có sản phẩm nào. Bấm "Thêm sản phẩm" để bắt đầu.' }}
        className="custom-product-table"
        expandable={{
          expandedRowKeys,
          onExpandedRowsChange: (keys) => setExpandedRowKeys(Array.from(keys)),
          expandIcon: ({ expanded, onExpand, record }) => (
            <Button
              type="text"
              size="small"
              icon={expanded ? <MinusOutlined /> : <PlusOutlined />}
              onClick={(e) => {
                e.stopPropagation();
                onExpand(record, e);
              }}
              style={{ color: '#16a34a', padding: 0, width: 24, height: 24 }}
            />
          ),
          expandedRowRender: (record: Product) => {
            const variants = record.variants || [];
            return (
              <div style={{ padding: '8px 16px 16px 76px', backgroundColor: '#fafafa', borderRadius: 8 }}>
                <Table
                  className="custom-variant-table"
                  size="small"
                  pagination={false}
                  rowKey="id"
                  dataSource={variants}
                  locale={{ emptyText: 'Chưa có biến thể nào' }}
                  columns={[
                    { title: 'Tên biến thể', dataIndex: 'name', key: 'name' },
                    {
                      title: 'Quy cách',
                      key: 'quantity',
                      render: (_: any, variant: ProductVariant) => variant.quantity ? `${variant.quantity}${variant.unit_symbol || ''}` : '—',
                    },
                    {
                      title: 'Giá bán',
                      dataIndex: 'price',
                      key: 'price',
                      render: (v: number) => formatPrice(v),
                    },
                    ...(!isStaff ? [{
                      title: 'Giá vốn',
                      dataIndex: 'cost_price',
                      key: 'cost_price',
                      render: (v: number) => formatPrice(v || 0),
                    }] : []),
                    {
                      title: 'Trạng thái',
                      dataIndex: 'is_active',
                      key: 'is_active',
                      render: (isActive: boolean, variant: ProductVariant) => (
                        <Switch
                          size="small"
                          checked={isActive !== false}
                          onChange={() => handleToggleVariant(variant)}
                          checkedChildren="Bán"
                          unCheckedChildren="Ẩn"
                        />
                      ),
                    },
                    {
                      title: '',
                      key: 'action',
                      align: 'right' as const,
                      render: (_: any, variant: ProductVariant) => (
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                          <Button
                            size="small"
                            icon={<EditOutlined style={{ fontSize: 12 }} />}
                            onClick={() => handleEditVariantClick(variant)}
                          />
                          <Button
                            size="small"
                            danger
                            icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                            onClick={() => {
                              Modal.confirm({
                                title: 'Xác nhận xóa biến thể',
                                content: `Bạn có chắc chắn muốn xóa biến thể "${variant.name}"?`,
                                okText: 'Xóa',
                                cancelText: 'Hủy',
                                onOk: () => handleDeleteVariant(variant),
                              });
                            }}
                          />
                        </div>
                      ),
                    },
                  ]}
                
                  scroll={{ x: 'max-content' }}
                  />
                <Button
                  type="dashed"
                  size="small"
                  icon={<PlusOutlined />}
                  onClick={() => handleAddVariantClick(record)}
                  style={{ marginTop: 12, color: '#16a34a', borderColor: '#bbf7d0', backgroundColor: '#f0fdf4' }}
                >
                  Thêm biến thể
                </Button>
              </div>
            );
          },
        }}
      />

      <style>{`
        .custom-product-modal .ant-modal-content {
          border-radius: 12px;
          padding: 16px 20px;
        }
        .custom-product-modal .ant-modal-header {
          margin-bottom: 0;
          padding-bottom: 0;
          border-bottom: none;
        }
        .custom-product-modal .ant-switch-checked {
          background-color: #16a34a !important;
        }
        .custom-product-modal .ant-form-item-label > label {
          font-weight: 600;
          color: #374151;
          height: auto;
        }
        .custom-product-modal .ant-form-item-label {
          padding-bottom: 4px;
        }
      `}</style>
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid #f3f4f6', paddingBottom: 16, marginBottom: 16 }}>
            <div style={{ backgroundColor: '#f0fdf4', padding: 8, borderRadius: 8, display: 'flex' }}>
              <EditOutlined style={{ color: '#16a34a', fontSize: 20 }} />
            </div>
            <div>
              <div style={{ fontSize: 20, fontWeight: 'bold', color: '#111' }}>
                {editingProductId ? "Sửa sản phẩm" : "Thêm sản phẩm mới"}
              </div>
              <div style={{ fontSize: 13, color: '#6b7280', marginTop: 4, fontWeight: 'normal' }}>
                Cập nhật thông tin sản phẩm
              </div>
            </div>
          </div>
        }
        open={showProductForm}
        onCancel={() => setShowProductForm(false)}
        footer={null}
        destroyOnClose
        width={600}
        className="custom-product-modal"
        closeIcon={<div style={{ fontSize: 16, color: '#6b7280', marginTop: 8 }}>✕</div>}
      >
        <Form form={form} onFinish={handleProductSubmit} layout="vertical" initialValues={formData} requiredMark={false}>
          <div style={{ display: 'flex', gap: 20 }}>
            {/* Left Column - Image & Status */}
            <div style={{ width: 180, flexShrink: 0, borderRight: '1px solid #f3f4f6', paddingRight: 20 }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: '#111' }}>Ảnh sản phẩm</div>

              <div style={{ position: 'relative', width: '100%', aspectRatio: '3/4', backgroundColor: '#f9fafb', borderRadius: 12, overflow: 'hidden', border: '1px solid #e5e7eb', marginBottom: 12 }}>
                {(preview || formData.image_url) ? (
                  <img src={preview || formData.image_url} alt="product preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#d1d5db' }}>
                    Chưa có ảnh
                  </div>
                )}
              </div>

              <Upload
                showUploadList={false}
                beforeUpload={(file) => {
                  const isJpgOrPng = file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp';
                  if (!isJpgOrPng) {
                    message.error('Chỉ được upload file JPG/PNG/WEBP!');
                    return false;
                  }
                  const isLt2M = file.size / 1024 / 1024 < 2;
                  if (!isLt2M) {
                    message.error('Ảnh phải nhỏ hơn 2MB!');
                    return false;
                  }
                  return false;
                }}
                onChange={async (info) => {
                  if (info.file) {
                    setUploading(true);
                    try {
                      const fileToRead = info.file.originFileObj || (info.file as any);
                      const reader = new FileReader();
                      reader.onload = (e) => {
                        const base64 = e.target?.result as string;
                        setFormData({ ...formData, image_base64: base64 });
                        setPreview(base64);
                      };
                      reader.readAsDataURL(fileToRead);
                    } catch (error) {
                      message.error('Lỗi khi đọc file ảnh');
                    } finally {
                      setUploading(false);
                    }
                  }
                }}
              >
                <div style={{ width: 156, border: '1px dashed #d1d5db', borderRadius: 8, padding: '8px 4px', textAlign: 'center', cursor: 'pointer', backgroundColor: '#fff' }}>
                  <UploadOutlined style={{ color: '#16a34a', fontSize: 20, marginBottom: 4 }} />
                  <div style={{ color: '#16a34a', fontWeight: 600, fontSize: 13 }}>Thay đổi ảnh</div>
                  <div style={{ color: '#9ca3af', fontSize: 11, marginTop: 2 }}>Tối đa 2MB</div>
                </div>
              </Upload>

              <div style={{ marginTop: 20, paddingTop: 20, borderTop: '1px solid #f3f4f6' }}>
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: '#111' }}>Trạng thái</div>
                <Form.Item name="is_active" valuePropName="checked" style={{ marginBottom: 4 }}>
                  <Switch
                     checkedChildren={<span style={{ fontWeight: 600 }}>Đang bán</span>}
                     unCheckedChildren="Đã ẩn"
                  />
                </Form.Item>
                <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 8 }}>Sản phẩm sẽ hiển thị và có thể đặt hàng</div>
              </div>
            </div>

            {/* Right Column - Info */}
            <div style={{ flex: 1 }}>
              <Form.Item
                label={<span><span style={{color: '#ef4444'}}>*</span> Tên sản phẩm</span>}
                name="name"
                rules={[{ required: true, message: 'Vui lòng nhập tên sản phẩm' }]}
              >
                <Input
                  showCount
                  maxLength={100}
                  style={{ height: 36, borderRadius: 6, borderColor: '#e5e7eb' }}
                />
              </Form.Item>

              <Form.Item
                label={<span><span style={{color: '#ef4444'}}>*</span> Danh mục sản phẩm</span>}
                name="category_id"
                rules={[{ required: true, message: 'Vui lòng chọn danh mục' }]}
              >
                <Select loading={categoriesLoading} style={{ height: 36 }}>
                  {categories.map((cat) => (
                    <Option key={cat.id} value={cat.id}>{cat.name}</Option>
                  ))}
                </Select>
              </Form.Item>

              <div style={{ display: 'flex', gap: 16 }}>
                 <Form.Item
                   style={{ flex: 1 }}
                   label={<span><span style={{color: '#ef4444'}}>*</span> Giá bán</span>}
                   name="price"
                   rules={[{ required: true, message: 'Vui lòng nhập giá bán' }]}
                 >
                   <Input type="number" style={{ height: 36, borderRadius: 6, borderColor: '#e5e7eb' }} suffix={<span style={{color: '#6b7280'}}>đ</span>} />
                 </Form.Item>

                 {!isStaff && (
                   <Form.Item
                     style={{ flex: 1 }}
                     label={<span>Giá vốn</span>}
                     name="cost_price"
                   >
                     <Input type="number" style={{ height: 36, borderRadius: 6, borderColor: '#e5e7eb' }} suffix={<span style={{color: '#6b7280'}}>đ</span>} />
                   </Form.Item>
                 )}
              </div>

              <Form.Item
                label={<span>Mô tả</span>}
                name="description"
                style={{ marginBottom: 0 }}
              >
                <Input.TextArea showCount maxLength={500} rows={3} style={{ borderRadius: 6, borderColor: '#e5e7eb' }} />
              </Form.Item>

              {!editingProductId && (
                <div style={{ marginTop: 12, fontSize: 12, color: '#9ca3af' }}>
                  Sản phẩm sẽ tự động có 1 biến thể "Mặc định" dùng giá bán/giá vốn ở trên. Bạn có thể thêm các biến thể khác (dung tích khác nhau...) sau khi tạo sản phẩm.
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 20, paddingTop: 16, borderTop: '1px solid #f3f4f6' }}>
            <Button onClick={() => setShowProductForm(false)} style={{ height: 36, padding: '0 20px', borderRadius: 8, fontWeight: 600, borderColor: '#e5e7eb', color: '#374151' }}>
              Hủy bỏ
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={uploading}
              icon={<EditOutlined />}
              style={{ height: 36, padding: '0 20px', borderRadius: 8, fontWeight: 600, backgroundColor: '#16a34a', borderColor: '#16a34a' }}
            >
              Lưu thay đổi
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Variant Modal */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid #f3f4f6', paddingBottom: 16, marginBottom: 16 }}>
            <div style={{ backgroundColor: '#f3e8ff', padding: 8, borderRadius: 8, display: 'flex' }}>
              <TagsOutlined style={{ color: '#9333ea', fontSize: 20 }} />
            </div>
            <div>
              <div style={{ fontSize: 20, fontWeight: 'bold', color: '#111' }}>
                {editingVariant ? "Sửa biến thể" : "Thêm biến thể mới"}
              </div>
              <div style={{ fontSize: 13, color: '#6b7280', marginTop: 4, fontWeight: 'normal' }}>
                Ví dụ: 300ml, 200ml, size lớn/nhỏ...
              </div>
            </div>
          </div>
        }
        open={showVariantForm}
        onCancel={() => setShowVariantForm(false)}
        footer={null}
        destroyOnClose
        width={440}
        className="custom-product-modal"
        closeIcon={<div style={{ fontSize: 16, color: '#6b7280', marginTop: 8 }}>✕</div>}
      >
        <Form form={variantForm} onFinish={handleVariantSubmit} layout="vertical" requiredMark={false}>
          <Form.Item
            label={<span><span style={{color: '#ef4444'}}>*</span> Tên biến thể</span>}
            name="name"
            rules={[{ required: true, message: 'Vui lòng nhập tên biến thể' }]}
          >
            <Input placeholder="Ví dụ: 300ml" style={{ height: 36, borderRadius: 6, borderColor: '#e5e7eb' }} />
          </Form.Item>

          <div style={{ display: 'flex', gap: 16 }}>
            <Form.Item style={{ flex: 1 }} label="Quy cách" name="quantity">
              <InputNumber min={0} style={{ width: '100%', height: 36 }} placeholder="Ví dụ: 300" />
            </Form.Item>
            <Form.Item style={{ flex: 1 }} label="Đơn vị tính" name="unit_id">
              <Select placeholder="Chọn đơn vị (ml, g, ...)" style={{ height: 36 }} allowClear>
                {units.map((u) => (
                  <Option key={u.id} value={u.id}>{u.name} ({u.symbol})</Option>
                ))}
              </Select>
            </Form.Item>
          </div>

          <div style={{ display: 'flex', gap: 16 }}>
            <Form.Item
              style={{ flex: 1 }}
              label={<span><span style={{color: '#ef4444'}}>*</span> Giá bán</span>}
              name="price"
              rules={[{ required: true, message: 'Vui lòng nhập giá bán' }]}
            >
              <InputNumber min={0} style={{ width: '100%', height: 36 }} suffix="đ" />
            </Form.Item>

            <Form.Item style={{ flex: 1 }} label="Giá vốn" name="cost_price">
              <InputNumber min={0} style={{ width: '100%', height: 36 }} suffix="đ" />
            </Form.Item>
          </div>

          <Form.Item name="is_active" valuePropName="checked" label="Trạng thái">
            <Switch checkedChildren="Đang bán" unCheckedChildren="Đã ẩn" defaultChecked />
          </Form.Item>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 8, paddingTop: 16, borderTop: '1px solid #f3f4f6' }}>
            <Button onClick={() => setShowVariantForm(false)} style={{ height: 36, padding: '0 20px', borderRadius: 8, fontWeight: 600, borderColor: '#e5e7eb', color: '#374151' }}>
              Hủy bỏ
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={variantSubmitting}
              icon={<EditOutlined />}
              style={{ height: 36, padding: '0 20px', borderRadius: 8, fontWeight: 600, backgroundColor: '#9333ea', borderColor: '#9333ea' }}
            >
              Lưu biến thể
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
}
