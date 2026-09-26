import React, { useEffect, useState } from 'react';
import { Card, Table, Button, Space, Modal, Form, Select, InputNumber, Typography, Row, Col, Input, message } from 'antd';
import { PlusOutlined, DeleteOutlined, ReloadOutlined, EditOutlined, SearchOutlined, ExclamationCircleOutlined, MinusOutlined } from '@ant-design/icons';

// API Imports (Đảm bảo các file API này đã tồn tại theo chuẩn của nhóm)
import { productVariantAPI } from "../api/productVariantAPI";
import { ingredientAPI, Ingredient } from "../api/ingredientAPI";
import { unitAPI, Unit } from "../api/unitAPI";
import { recipeAPI } from "../api/recipeAPI";
import { calculateIngredientCost } from "../utils/unitConversion";
import { useAuth } from "../contexts/AuthContext";
import { describeApiError } from "../api/axiosClient";
import { THEME } from '../theme';
import useCurrentUser from '../hooks/useCurrentUser';

const { Title, Text } = Typography;
const { Option, OptGroup } = Select;
const { confirm } = Modal;

const Recipes: React.FC = () => {
  const { isStaff } = useCurrentUser();
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [form] = Form.useForm();
  const [totalCost, setTotalCost] = useState(0);
  const [loading, setLoading] = useState(false);

  const [searchText, setSearchText] = useState("");
  const [editingRecipeId, setEditingRecipeId] = useState<number | null>(null);
  const [expandedRowKeys, setExpandedRowKeys] = useState<React.Key[]>([]);

  const [variants, setVariants] = useState<any[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [recipesList, setRecipesList] = useState<any[]>([]);
  const [recipeIngredients, setRecipeIngredients] = useState<any[]>([]);

  const fetchAllData = async () => {
    try {
      setLoading(true);
      const [variantsData, ingredientsData, unitsData, recipesData] = await Promise.all([
        productVariantAPI.getAll().catch(() => []),
        ingredientAPI.getAll().catch(() => []),
        unitAPI.getAll().catch(() => []),
        recipeAPI.getAll().catch(() => []),
      ]);

      setVariants(variantsData || []);
      setIngredients(ingredientsData || []);
      setUnits(unitsData || []);
      setRecipesList(recipesData || []);

      // Fetch all recipe ingredients
      try {
        const allIngredientsRes = await Promise.all(
          (recipesData || []).map(recipe =>
            recipeAPI.getIngredientsByRecipe(recipe.id).catch(() => [])
          )
        );
        const flattened = allIngredientsRes.flat();
        setRecipeIngredients(flattened || []);
      } catch (e) {
        setRecipeIngredients([]);
      }
    } catch (error: any) {
      console.error("Error fetching data:", error);
      message.error(describeApiError(error, "Lỗi khi tải dữ liệu từ máy chủ, vui lòng thử tải lại trang.").message, 6);
    } finally {
      setLoading(false);
    }
  };

  // Đổi chi nhánh trên Header sẽ tăng branchVersion, kéo theo lần fetch lại
  // dữ liệu của trang này - thay cho việc nạp lại toàn bộ ứng dụng như trước.
  const { branchVersion } = useAuth();

  useEffect(() => {
    fetchAllData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchVersion]);

  const handleDelete = (id: number) => {
    confirm({
      title: 'Xác nhận xóa công thức',
      icon: <ExclamationCircleOutlined style={{ color: '#ef4444' }} />,
      content: 'Bạn có chắc chắn muốn xóa công thức này không? Thao tác này không thể hoàn tác.',
      okText: 'Xóa',
      okType: 'danger',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          await recipeAPI.delete(id);
          message.success('Đã xóa công thức thành công!');
          fetchAllData();
        } catch (error: any) {
          message.error(describeApiError(error, 'Lỗi khi xóa công thức, vui lòng thử lại.').message, 6);
        }
      },
    });
  };

  const handleEdit = (record: any) => {
    setEditingRecipeId(record.id);
    form.setFieldsValue({
      product_variant_id: record.product_variant_id,
    });
    // Load existing recipe ingredients
    const existingIngredients = recipeIngredients.filter(ri => ri.recipe_id === record.id);
    if (existingIngredients.length > 0) {
      form.setFieldsValue({
        recipe_items: existingIngredients.map(ri => ({
          ingredient_id: ri.ingredient_id,
          quantity: ri.quantity,
          unit_id: ri.unit_id,
        }))
      });
    } else {
      form.setFieldsValue({
        recipe_items: [{}],
      });
    }
    setTotalCost(0);
    setIsModalVisible(true);
  };

  const tableData = recipesList.map(recipe => {
    const variant = variants.find(v => v.id === recipe.product_variant_id);
    const recipeIngs = recipeIngredients.filter(ri => ri.recipe_id === recipe.id);

    // Calculate total cost for this recipe
    let totalRecipeCost = 0;
    recipeIngs.forEach(ri => {
      const ingredient = ingredients.find(ing => ing.id === ri.ingredient_id);
      const recipeUnit = units.find(u => u.id === ri.unit_id);
      const ingredientUnit = units.find(u => u.id === ingredient?.unit_id);

      if (ingredient && recipeUnit && ingredientUnit) {
        const cost = calculateIngredientCost(
          Number(ri.quantity),
          recipeUnit,
          ingredient as any,
          ingredientUnit,
          units
        );
        totalRecipeCost += cost;
      }
    });

    const productName = recipe.product_name || variant?.product_name || 'Sản phẩm không xác định';
    const variantName = recipe.variant_name || variant?.name;

    return {
      ...recipe,
      key: recipe.id,
      productName,
      variantName,
      displayName: variantName ? `${productName} — ${variantName}` : productName,
      totalCost: totalRecipeCost,
    };
  }).filter(item => item.displayName.toLowerCase().includes(searchText.toLowerCase()));

  const columns = [
    {
      title: 'Sản phẩm — Biến thể',
      dataIndex: 'displayName',
      key: 'displayName',
      render: (text: string) => <Text strong style={{ color: '#334155' }}>{text}</Text>
    },
    {
      title: 'Giá cost nguyên liệu',
      dataIndex: 'totalCost',
      key: 'totalCost',
      render: (val: number) => <Text strong>{(val || 0).toLocaleString()} đ</Text>
    },
    // Nhân viên xem công thức để biết định lượng, nhưng không sửa được (sửa công
    // thức là đổi giá vốn của món). Ẩn hẳn cột thao tác thay vì để họ bấm vào rồi
    // nhận lỗi 403 - nút bấm vào luôn báo lỗi còn khó chịu hơn là không có nút.
    ...(!isStaff ? [{
      title: 'Hành động',
      key: 'action',
      render: (_: any, record: any) => (
        <Space size="middle">
          <Button type="link" size="small" icon={<EditOutlined />} style={{ color: THEME.primaryGreen }} onClick={() => handleEdit(record)}>
            Chỉnh sửa
          </Button>
          <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={() => handleDelete(record.id)}>
            Xóa
          </Button>
        </Space>
      )
    }] : []),
  ];

  const handleValuesChange = (_: any, allValues: any) => {
    const items = allValues.recipe_items || [];
    let currentTotal = 0;

    items.forEach((item: any) => {
      if (item && item.ingredient_id && item.quantity && item.unit_id) {
        const selectedIngredient = ingredients.find(ing => ing.id === item.ingredient_id);
        const recipeUnit = units.find(u => u.id === item.unit_id);
        const ingredientUnit = units.find(u => u.id === selectedIngredient?.unit_id);

        if (selectedIngredient && recipeUnit && ingredientUnit) {
          const cost = calculateIngredientCost(
            Number(item.quantity),
            recipeUnit,
            selectedIngredient as any,
            ingredientUnit,
            units
          );
          currentTotal += cost;
        }
      }
    });

    setTotalCost(currentTotal);
  };

  const getItemCost = (ingredientId: number, quantity: number, unitId: number): number => {
    if (!ingredientId || !quantity || !unitId) return 0;

    const ingredient = ingredients.find(ing => ing.id === ingredientId);
    const recipeUnit = units.find(u => u.id === unitId);
    const ingredientUnit = units.find(u => u.id === ingredient?.unit_id);

    if (!ingredient || !recipeUnit || !ingredientUnit) return 0;

    return calculateIngredientCost(
      Number(quantity),
      recipeUnit,
      ingredient as any,
      ingredientUnit,
      units
    );
  };

  const handleFinish = async (values: any) => {
    try {
      setLoading(true);

      // Filter out empty recipe items
      const validItems = (values.recipe_items || []).filter((item: any) => item && item.ingredient_id && item.quantity && item.unit_id);

      if (validItems.length === 0) {
        message.error('Vui lòng thêm ít nhất một nguyên liệu!');
        setLoading(false);
        return;
      }

      let recipeId = editingRecipeId;

      if (editingRecipeId) {
        // Update existing recipe
        await recipeAPI.update(editingRecipeId, { product_variant_id: values.product_variant_id });

        // Delete old ingredients
        const oldIngredients = recipeIngredients.filter(ri => ri.recipe_id === editingRecipeId);
        for (const ing of oldIngredients) {
          await recipeAPI.deleteIngredient(ing.id);
        }
      } else {
        // Create new recipe
        const newRecipe = await recipeAPI.create({ product_variant_id: values.product_variant_id });
        recipeId = newRecipe.id;
      }

      // Add new ingredients
      for (const item of validItems) {
        await recipeAPI.addIngredient({
          recipe_id: recipeId!,
          ingredient_id: item.ingredient_id,
          quantity: item.quantity,
          unit_id: item.unit_id,
        });
      }

      message.success(editingRecipeId ? 'Cập nhật công thức thành công!' : 'Tạo công thức thành công!');
      setIsModalVisible(false);
      form.resetFields();
      setTotalCost(0);
      setEditingRecipeId(null);
      fetchAllData();
    } catch (error: any) {
      const errorMsg = error?.response?.data?.error || 'Lỗi khi lưu công thức!';
      message.error(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  // Group variants by product for the Select's optGroup
  const variantsByProduct = variants.reduce((acc: Record<string, any[]>, v) => {
    const key = v.product_name || `Sản phẩm #${v.product_id}`;
    if (!acc[key]) acc[key] = [];
    acc[key].push(v);
    return acc;
  }, {});

  return (
    <div style={{ padding: '24px', backgroundColor: THEME.bgPage, minHeight: '100vh' }}>

      <div style={{ display: 'flex', flexWrap: 'wrap', rowGap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <Title level={4} style={{ margin: 0, color: '#1e293b' }}>Quản lý công thức</Title>
          <Text type="secondary">Danh sách công thức theo từng biến thể sản phẩm và giá cost nguyên liệu thực tế</Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={fetchAllData} loading={loading}>Tải lại</Button>
          {!isStaff && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            style={{ backgroundColor: THEME.primaryGreen }}
            onClick={() => {
              setEditingRecipeId(null);
              form.resetFields();
              form.setFieldsValue({
                recipe_items: [{}],
              });
              setTotalCost(0);
              setIsModalVisible(true);
            }}
          >
            Thêm công thức
          </Button>
          )}
        </Space>
      </div>

      <Card variant="borderless" style={{ borderRadius: '12px', boxShadow: THEME.shadowSubtle }}>
        <Input
          placeholder="Tìm kiếm công thức..."
          prefix={<SearchOutlined style={{ color: '#cbd5e1' }} />}
          style={{ width: 300, marginBottom: '20px', borderRadius: '8px' }}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          allowClear
        />
        <Table
          columns={columns}
          dataSource={tableData}
          rowKey="id"
          loading={loading}
          locale={{ emptyText: "Chưa có công thức nào" }}
          pagination={{
            pageSize: 6,
            showTotal: (total, range) => {
              const currentPage = Math.ceil(range[1] / 6);
              const totalPages = Math.ceil(total / 6);
              return `Trang ${currentPage} / ${totalPages}`;
            }
          }}
          expandable={{
            expandedRowKeys,
            onExpandedRowsChange: (keys) => setExpandedRowKeys(Array.from(keys)),
            expandedRowRender: (record: any) => {
              const recipeIngs = recipeIngredients.filter(ri => ri.recipe_id === record.id);

              if (recipeIngs.length === 0) {
                return <Text type="secondary">Chưa có nguyên liệu trong công thức này</Text>;
              }

              return (
                <div style={{ padding: '16px', backgroundColor: '#f8fafc', borderRadius: '8px' }}>
                  <Text strong style={{ display: 'block', marginBottom: '16px' }}>Thành phần nguyên liệu:</Text>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {recipeIngs.map((ing, idx) => {
                      const ingredient = ingredients.find(i => i.id === ing.ingredient_id);
                      const recipeUnit = units.find(u => u.id === ing.unit_id);
                      const ingredientUnit = units.find(u => u.id === ingredient?.unit_id);

                      let cost = 0;
                      if (ingredient && recipeUnit && ingredientUnit) {
                        cost = calculateIngredientCost(
                          Number(ing.quantity),
                          recipeUnit,
                          ingredient as any,
                          ingredientUnit,
                          units
                        );
                      }

                      return (
                        <Card key={idx} size="small" style={{ border: `1px solid ${THEME.borderLight}` }}>
                          <Row gutter={16}>
                            <Col span={6}>
                              <div style={{ color: '#64748b', fontSize: '12px' }}>Nguyên liệu</div>
                              <div style={{ fontSize: '14px', fontWeight: 500, marginTop: '4px' }}>
                                {ingredient?.name}
                              </div>
                            </Col>
                            <Col span={6}>
                              <div style={{ color: '#64748b', fontSize: '12px' }}>Số lượng</div>
                              <div style={{ fontSize: '14px', fontWeight: 500, marginTop: '4px' }}>
                                {ing.quantity} {recipeUnit?.symbol}
                              </div>
                            </Col>
                            <Col span={6}>
                              <div style={{ color: '#64748b', fontSize: '12px' }}>Giá nhập</div>
                              <div style={{ fontSize: '14px', fontWeight: 500, marginTop: '4px' }}>
                                {(ingredient?.avg_price || 0).toLocaleString()} đ / {ingredientUnit?.symbol}
                              </div>
                            </Col>
                            <Col span={6}>
                              <div style={{ color: '#64748b', fontSize: '12px' }}>Giá cost</div>
                              <div style={{ fontSize: '14px', fontWeight: 500, marginTop: '4px', color: THEME.primaryGreen }}>
                                {cost.toLocaleString()} đ
                              </div>
                            </Col>
                          </Row>
                        </Card>
                      );
                    })}
                  </div>
                </div>
              );
            },
            expandIcon: ({ expanded, onExpand, record }: any) => (
              <Button
                type="text"
                icon={expanded ? <MinusOutlined /> : <PlusOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  onExpand(record);
                }}
                style={{ color: THEME.primaryGreen, padding: 0 }}
              />
            ),
          }}
        
          scroll={{ x: 'max-content' }}
          />
      </Card>

      <Modal
        title={<span style={{ fontSize: '18px', fontWeight: 600 }}>{editingRecipeId ? 'Chỉnh sửa công thức' : 'Tạo công thức mới'}</span>}
        open={isModalVisible}
        onCancel={() => {
          setIsModalVisible(false);
          setEditingRecipeId(null);
          form.resetFields();
          setTotalCost(0);
        }}
        width={850}
        footer={[
          <Button key="back" onClick={() => {
            setIsModalVisible(false);
            setEditingRecipeId(null);
            form.resetFields();
            setTotalCost(0);
          }}>Hủy</Button>,
          <Button key="submit" type="primary" style={{ backgroundColor: THEME.primaryGreen }} onClick={() => form.submit()} loading={loading}>
            {editingRecipeId ? 'Cập nhật công thức' : 'Lưu công thức'}
          </Button>,
        ]}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleFinish}
          onValuesChange={handleValuesChange}
          style={{ marginTop: '20px' }}
        >
          <Form.Item
            name="product_variant_id"
            label={<Text strong>Chọn biến thể sản phẩm <span style={{color: 'red'}}>*</span></Text>}
            rules={[{ required: true, message: 'Vui lòng chọn biến thể sản phẩm!' }]}
          >
            <Select
              placeholder="Chọn biến thể để tạo công thức"
              size="large"
              showSearch
              filterOption={(input, option) => {
                // Search must match the product name too (only visible as the OptGroup
                // label, not inside each Option's own text), not just the variant label.
                const variant = variants.find(v => v.id === option?.value);
                const searchable = `${variant?.product_name || ''} ${variant?.name || ''} ${variant?.quantity || ''}`.toLowerCase();
                return searchable.includes(input.toLowerCase());
              }}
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

          <div style={{ marginTop: '24px', marginBottom: '12px', fontWeight: 600, fontSize: '15px' }}>
            Danh sách nguyên liệu
          </div>

          <Row gutter={12} style={{ marginBottom: '8px', paddingBottom: '8px', borderBottom: `1px solid ${THEME.borderLight}`, color: '#64748b', fontSize: '13px', fontWeight: 500 }}>
            <Col span={7}>Nguyên liệu</Col>
            <Col span={4}>Số lượng</Col>
            <Col span={5}>Đơn vị</Col>
            <Col span={6}>Giá cost (Tự động)</Col>
            <Col span={2} style={{ textAlign: 'center' }}>Xóa</Col>
          </Row>

          <Form.List name="recipe_items" initialValue={[{}]}>
            {(fields, { add, remove }) => (
              <>
                {fields.map(({ key, name, ...restField }) => {
                  const ingredientId = form.getFieldValue(['recipe_items', name, 'ingredient_id']);
                  const quantity = form.getFieldValue(['recipe_items', name, 'quantity']);
                  const unitId = form.getFieldValue(['recipe_items', name, 'unit_id']);
                  const itemCost = getItemCost(ingredientId, quantity, unitId);

                  return (
                    <Row key={key} gutter={12} style={{ marginBottom: '12px', alignItems: 'center' }}>
                      <Col span={7}>
                        <Form.Item {...restField} name={[name, 'ingredient_id']} rules={[{ required: true, message: 'Thiếu' }]} style={{ marginBottom: 0 }}>
                          <Select placeholder="Chọn nguyên liệu" showSearch optionFilterProp="children">
                            {ingredients.map(ing => (
                              <Option key={ing.id} value={ing.id}>{ing.name}</Option>
                            ))}
                          </Select>
                        </Form.Item>
                      </Col>
                      <Col span={4}>
                        <Form.Item {...restField} name={[name, 'quantity']} rules={[{ required: true, message: 'Thiếu' }]} style={{ marginBottom: 0 }}>
                          <InputNumber placeholder="0" min={0.01} step={0.1} style={{ width: '100%' }} />
                        </Form.Item>
                      </Col>
                      <Col span={5}>
                        <Form.Item {...restField} name={[name, 'unit_id']} rules={[{ required: true, message: 'Thiếu' }]} style={{ marginBottom: 0 }}>
                          <Select placeholder="Chọn đơn vị">
                            {units.map(unit => (
                              <Option key={unit.id} value={unit.id}>{unit.symbol || unit.name}</Option>
                            ))}
                          </Select>
                        </Form.Item>
                      </Col>
                      <Col span={6}>
                        <div style={{ padding: '6px 12px', backgroundColor: '#f8fafc', borderRadius: '6px', border: `1px solid ${THEME.borderLight}`, color: THEME.primaryGreen, fontWeight: 500, fontSize: '14px' }}>
                          {itemCost > 0 ? itemCost.toLocaleString() + ' đ' : '─'}
                        </div>
                      </Col>
                      <Col span={2} style={{ textAlign: 'center' }}>
                        <Button
                          type="text"
                          danger
                          icon={<DeleteOutlined style={{ fontSize: '16px' }} />}
                          onClick={() => {
                            remove(name);
                            setTimeout(() => handleValuesChange({}, form.getFieldsValue()), 0);
                          }}
                        />
                      </Col>
                    </Row>
                  );
                })}

                <Form.Item style={{ marginTop: '16px', marginBottom: '24px' }}>
                  <Button type="dashed" onClick={() => add()} block icon={<PlusOutlined />} style={{ color: THEME.primaryGreen, borderColor: '#bbf7d0', backgroundColor: '#f0fdf4' }}>
                    Thêm nguyên liệu khác
                  </Button>
                </Form.Item>
              </>
            )}
          </Form.List>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px', backgroundColor: '#f8fafc', borderRadius: '8px', border: `1px solid ${THEME.borderLight}` }}>
            <Text strong style={{ color: '#475569' }}>Tổng cost nguyên liệu dự kiến:</Text>
            <Text strong style={{ color: THEME.primaryGreen, fontSize: '18px' }}>
              {totalCost.toLocaleString()} đ
            </Text>
          </div>

        </Form>
      </Modal>
    </div>
  );
};

export default Recipes;
