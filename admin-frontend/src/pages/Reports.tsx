import React, { useMemo, useState } from 'react';
import { Card, Row, Col, Typography, Button, Modal, DatePicker, Radio, Checkbox, InputNumber, Space, message, Form, Table, Tooltip, Empty } from 'antd';
import { FileExcelOutlined, BarChartOutlined, ShoppingCartOutlined, ShopOutlined, UserOutlined, DatabaseOutlined, AppstoreOutlined, PartitionOutlined, QuestionCircleOutlined, EyeOutlined, ClusterOutlined, CarOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { saveAs } from 'file-saver';
import ExcelJS from 'exceljs';
import reportAPI from '../api/reportAPI';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

interface ReportField {
  label: string;
  value: string;
}

interface ReportOption {
  title: string;
  radioOptions: { label: string; value: string }[];
  fields: ReportField[];
  filters?: { label: string; value: string }[];
}

type ReportOptions = Record<string, ReportOption>;

const cardItems = [
  { key: 'revenue', label: 'Doanh thu', icon: <BarChartOutlined /> },
  { key: 'orders', label: 'Đơn hàng', icon: <ShoppingCartOutlined /> },
  { key: 'products', label: 'Sản phẩm', icon: <AppstoreOutlined /> },
  { key: 'customers', label: 'Khách hàng', icon: <UserOutlined /> },
  { key: 'inventory', label: 'Kho', icon: <DatabaseOutlined /> },
  { key: 'ingredients', label: 'Nguyên liệu', icon: <PartitionOutlined /> },
  { key: 'recipes', label: 'Công thức', icon: <ShopOutlined /> },
  { key: 'branches', label: 'So sánh chi nhánh', icon: <ClusterOutlined /> },
  { key: 'customer_cost', label: 'Phí ship & chi phí', icon: <CarOutlined /> },
];

const reportOptions: ReportOptions = {
  revenue: {
    title: 'XUẤT BÁO CÁO DOANH THU',
    radioOptions: [
      { label: 'Tổng quan kinh doanh', value: 'overview' },
      { label: 'Doanh thu theo ngày', value: 'daily' },
      { label: 'Doanh thu theo tháng', value: 'monthly' },
      { label: 'Lợi nhuận', value: 'profit' },
      { label: 'Top sản phẩm bán chạy', value: 'top_products' },
      { label: 'Top khách hàng', value: 'top_customers' },
      { label: 'Chi phí nhập nguyên liệu', value: 'ingredient_cost' },
    ],
    fields: [
      { label: 'Tổng doanh thu', value: 'total_revenue' },
      { label: 'Tổng đơn hàng', value: 'total_orders' },
      { label: 'Giá trị đơn trung bình', value: 'avg_order_value' },
      { label: 'Tổng khách hàng', value: 'total_customers' },
      { label: 'Khách hàng mới', value: 'new_customers' },
      { label: 'Giá vốn hàng bán', value: 'cogs' },
      { label: 'Lợi nhuận gộp', value: 'gross_profit' },
      { label: 'Ngày', value: 'date' },
      { label: 'Tháng', value: 'date' },
      { label: 'Mã sản phẩm', value: 'product_code' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Danh mục', value: 'category' },
      { label: 'Số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu sản phẩm', value: 'revenue' },
      { label: 'Khách hàng', value: 'customer_name' },
      { label: 'Tổng chi tiêu', value: 'total_spent' },
    ],
  },
  orders: {
    title: 'XUẤT BÁO CÁO ĐƠN HÀNG',
    radioOptions: [
      { label: 'Danh sách đơn hàng', value: 'order_list' },
      { label: 'Đơn hàng theo trạng thái', value: 'status' },
      { label: 'Đơn hàng theo khách hàng', value: 'customer' },
      { label: 'Đơn hàng theo sản phẩm', value: 'product' },
      { label: 'Đơn hàng bị hủy', value: 'canceled' },
    ],
    filters: [
      { label: 'Hoàn thành', value: 'completed' },
      { label: 'Chờ xử lý', value: 'pending' },
      { label: 'Đã hủy', value: 'canceled' },
    ],
    fields: [
      { label: 'Mã đơn hàng', value: 'order_code' },
      { label: 'Khách hàng', value: 'customer' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Địa chỉ giao hàng', value: 'shipping_address' },
      { label: 'Sản phẩm trong đơn hàng', value: 'order_products' },
      { label: 'Tổng tiền', value: 'total_amount' },
      { label: 'Trạng thái', value: 'status' },
      { label: 'Ngày tạo', value: 'created_at' },
      { label: 'Số đơn hàng', value: 'order_count' },
      { label: 'Doanh thu', value: 'total_revenue' },
      { label: 'Mã khách hàng', value: 'customer_code' },
      { label: 'Sản phẩm', value: 'product_name' },
      { label: 'Số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu sản phẩm', value: 'revenue' },
    ],
  },
  products: {
    title: 'XUẤT BÁO CÁO SẢN PHẨM',
    radioOptions: [
      { label: 'Danh sách sản phẩm', value: 'product_list' },
      { label: 'Tồn kho sản phẩm', value: 'stock' },
      { label: 'Sản phẩm bán chạy', value: 'best_sellers' },
      { label: 'Doanh thu theo sản phẩm', value: 'revenue' },
      { label: 'Lợi nhuận theo sản phẩm', value: 'profit' },
    ],
    filters: [],
    fields: [
      { label: 'Mã sản phẩm', value: 'product_code' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Danh mục', value: 'category' },
      { label: 'Giá bán', value: 'sale_price' },
      { label: 'Giá vốn', value: 'cost_price' },
      { label: 'Tổng số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu', value: 'revenue' },
      { label: 'Lợi nhuận', value: 'profit' },
    ],
  },
  customers: {
    title: 'XUẤT BÁO CÁO KHÁCH HÀNG',
    radioOptions: [
      { label: 'Danh sách khách hàng', value: 'customer_list' },
      { label: 'Khách hàng VIP', value: 'vip' },
      { label: 'Khách hàng mới', value: 'new_customers' },
      { label: 'Lịch sử mua hàng', value: 'purchase_history' },
    ],
    filters: [],
    fields: [
      { label: 'Mã khách hàng', value: 'customer_code' },
      { label: 'Họ tên', value: 'customer_name' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Địa chỉ', value: 'address' },
      { label: 'Tổng chi tiêu', value: 'total_spent' },
      { label: 'Số đơn hàng', value: 'order_count' },
      { label: 'Ngày tham gia', value: 'created_at' },
    ],
  },
  inventory: {
    title: 'XUẤT BÁO CÁO KHO',
    radioOptions: [
      { label: 'Nhập kho', value: 'incoming' },
      { label: 'Xuất kho', value: 'outgoing' },
      { label: 'Nhập - Xuất - Tồn', value: 'in_out_stock' },
      { label: 'Lịch sử biến động kho', value: 'history' },
    ],
    filters: [],
    fields: [
      { label: 'Nguyên liệu', value: 'ingredient_name' },
      { label: 'Loại giao dịch', value: 'transaction_type' },
      { label: 'Số lượng', value: 'quantity' },
      { label: 'Giá nhập', value: 'cost_price' },
      { label: 'Ghi chú', value: 'note' },
      { label: 'Ngày giao dịch', value: 'transaction_date' },
    ],
  },
  ingredients: {
    title: 'XUẤT BÁO CÁO NGUYÊN LIỆU',
    radioOptions: [
      { label: 'Danh sách nguyên liệu', value: 'ingredient_list' },
      { label: 'Tồn kho nguyên liệu', value: 'stock' },
      { label: 'Nguyên liệu sắp hết', value: 'low_stock' },
      { label: 'Lịch sử nhập nguyên liệu', value: 'incoming_history' },
      { label: 'Lịch sử xuất nguyên liệu', value: 'outgoing_history' },
    ],
    filters: [],
    fields: [
      { label: 'Tên nguyên liệu', value: 'ingredient_name' },
      { label: 'Đơn vị', value: 'unit' },
      { label: 'Tồn kho hiện tại', value: 'stock' },
      { label: 'Giá trung bình', value: 'avg_cost' },
      { label: 'Tổng giá trị tồn kho', value: 'stock_value' },
      { label: 'Ngày giao dịch', value: 'transaction_date' },
    ],
  },
  branches: {
    title: 'SO SÁNH CÁC CHI NHÁNH',
    radioOptions: [
      { label: 'Tổng quan từng chi nhánh', value: 'comparison' },
      { label: 'Doanh thu theo ngày & chi nhánh', value: 'daily_by_branch' },
      { label: 'Sản phẩm bán chạy theo chi nhánh', value: 'top_products_by_branch' },
    ],
    filters: [],
    fields: [
      { label: 'Chi nhánh', value: 'branch_name' },
      { label: 'Mã chi nhánh', value: 'branch_code' },
      { label: 'Tổng đơn hàng', value: 'total_orders' },
      { label: 'Tổng doanh thu', value: 'total_revenue' },
      { label: 'Lợi nhuận', value: 'gross_profit' },
      { label: 'Giá vốn', value: 'cogs' },
      { label: 'Giá trị đơn trung bình', value: 'avg_order_value' },
    ],
  },
  customer_cost: {
    title: 'PHÍ SHIP & CHI PHÍ THEO KHÁCH HÀNG',
    radioOptions: [
      { label: 'Từng khách theo ngày', value: 'by_customer_day' },
      { label: 'Gộp theo khách', value: 'by_customer' },
      { label: 'Gộp theo ngày', value: 'by_day' },
    ],
    filters: [],
    fields: [
      { label: 'Ngày', value: 'date' },
      { label: 'Khách hàng', value: 'customer_name' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Địa chỉ', value: 'address' },
      { label: 'Số đơn', value: 'so_don' },
      { label: 'Doanh thu', value: 'doanh_thu' },
      { label: 'Phí ship thu của khách', value: 'ship_thu' },
      { label: 'Phí ship trả shipper', value: 'ship_tra' },
      { label: 'Chênh lệch ship', value: 'ship_chenh_lech' },
      { label: 'Giá vốn', value: 'gia_von' },
      { label: 'Vật tư đóng gói', value: 'vat_tu' },
      { label: 'Lợi nhuận', value: 'loi_nhuan' },
    ],
  },
  recipes: {
    title: 'XUẤT BÁO CÁO CÔNG THỨC',
    radioOptions: [
      { label: 'Danh sách công thức', value: 'recipe_list' },
      { label: 'Chi tiết công thức sản phẩm', value: 'recipe_details' },
      { label: 'Chi phí nguyên liệu theo công thức', value: 'ingredient_cost' },
    ],
    filters: [],
    fields: [
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Nguyên liệu', value: 'ingredients' },
      { label: 'Định lượng', value: 'quantity' },
      { label: 'Đơn vị', value: 'unit' },
      { label: 'Giá trung bình nguyên liệu', value: 'avg_cost' },
      { label: 'Chi phí nguyên liệu', value: 'ingredient_cost' },
    ],
  },
};

const reportFieldsByType: Record<string, Record<string, ReportField[]>> = {
  customer_cost: {
    by_customer_day: [
      { label: 'Ngày', value: 'date' },
      { label: 'Khách hàng', value: 'customer_name' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Số đơn', value: 'so_don' },
      { label: 'Doanh thu', value: 'doanh_thu' },
      { label: 'Phí ship thu của khách', value: 'ship_thu' },
      { label: 'Phí ship trả shipper', value: 'ship_tra' },
      { label: 'Chênh lệch ship', value: 'ship_chenh_lech' },
      { label: 'Giá vốn', value: 'gia_von' },
      { label: 'Vật tư đóng gói', value: 'vat_tu' },
      { label: 'Lợi nhuận', value: 'loi_nhuan' },
    ],
    by_customer: [
      { label: 'Khách hàng', value: 'customer_name' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Địa chỉ', value: 'address' },
      { label: 'Số đơn', value: 'so_don' },
      { label: 'Doanh thu', value: 'doanh_thu' },
      { label: 'Phí ship thu của khách', value: 'ship_thu' },
      { label: 'Phí ship trả shipper', value: 'ship_tra' },
      { label: 'Chênh lệch ship', value: 'ship_chenh_lech' },
      { label: 'Giá vốn', value: 'gia_von' },
      { label: 'Vật tư đóng gói', value: 'vat_tu' },
      { label: 'Lợi nhuận', value: 'loi_nhuan' },
    ],
    by_day: [
      { label: 'Ngày', value: 'date' },
      { label: 'Số đơn', value: 'so_don' },
      { label: 'Doanh thu', value: 'doanh_thu' },
      { label: 'Phí ship thu của khách', value: 'ship_thu' },
      { label: 'Phí ship trả shipper', value: 'ship_tra' },
      { label: 'Chênh lệch ship', value: 'ship_chenh_lech' },
      { label: 'Giá vốn', value: 'gia_von' },
      { label: 'Vật tư đóng gói', value: 'vat_tu' },
      { label: 'Lợi nhuận', value: 'loi_nhuan' },
    ],
  },
  branches: {
    comparison: [
      { label: 'Chi nhánh', value: 'branch_name' },
      { label: 'Mã chi nhánh', value: 'branch_code' },
      { label: 'Tổng đơn hàng', value: 'total_orders' },
      { label: 'Tổng doanh thu', value: 'total_revenue' },
      { label: 'Giá vốn', value: 'cogs' },
      { label: 'Lợi nhuận', value: 'gross_profit' },
      { label: 'Giá trị đơn trung bình', value: 'avg_order_value' },
    ],
    daily_by_branch: [
      { label: 'Ngày', value: 'date' },
      { label: 'Chi nhánh', value: 'branch_name' },
      { label: 'Tổng đơn hàng', value: 'total_orders' },
      { label: 'Tổng doanh thu', value: 'total_revenue' },
      { label: 'Lợi nhuận', value: 'gross_profit' },
    ],
    top_products_by_branch: [
      { label: 'Chi nhánh', value: 'branch_name' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu', value: 'revenue' },
    ],
  },
  revenue: {
    overview: [
      { label: 'Tổng doanh thu', value: 'total_revenue' },
      { label: 'Tổng đơn hàng', value: 'total_orders' },
      { label: 'Giá trị đơn trung bình', value: 'avg_order_value' },
      { label: 'Tổng khách hàng', value: 'total_customers' },
      { label: 'Khách hàng mới', value: 'new_customers' },
      { label: 'Giá vốn hàng bán', value: 'cogs' },
      { label: 'Lợi nhuận gộp', value: 'gross_profit' },
    ],
    daily: [
      { label: 'Ngày', value: 'date' },
      { label: 'Tổng đơn hàng', value: 'total_orders' },
      { label: 'Tổng doanh thu', value: 'total_revenue' },
      { label: 'Giá trị đơn trung bình', value: 'avg_order_value' },
    ],
    monthly: [
      { label: 'Tháng', value: 'date' },
      { label: 'Tổng đơn hàng', value: 'total_orders' },
      { label: 'Tổng doanh thu', value: 'total_revenue' },
      { label: 'Giá trị đơn trung bình', value: 'avg_order_value' },
    ],
    profit: [
      { label: 'Tổng doanh thu', value: 'total_revenue' },
      { label: 'Giá vốn', value: 'cogs' },
      { label: 'Lợi nhuận gộp', value: 'gross_profit' },
    ],
    top_products: [
      { label: 'Mã sản phẩm', value: 'product_code' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Danh mục', value: 'category' },
      { label: 'Tổng số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu sản phẩm', value: 'revenue' },
    ],
    top_customers: [
      { label: 'Mã khách hàng', value: 'customer_code' },
      { label: 'Tên khách hàng', value: 'customer_name' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Tổng chi tiêu', value: 'total_spent' },
      { label: 'Số đơn hàng', value: 'order_count' },
    ],
    ingredient_cost: [
      { label: 'Tên nguyên liệu', value: 'ingredient_name' },
      { label: 'Tổng số lượng', value: 'total_quantity' },
      { label: 'Tổng chi phí', value: 'total_cost' },
    ],
  },
  orders: {
    order_list: [
      { label: 'Mã đơn hàng', value: 'order_code' },
      { label: 'Khách hàng', value: 'customer' },
      { label: 'Địa chỉ giao hàng', value: 'shipping_address' },
      { label: 'Sản phẩm trong đơn hàng', value: 'order_products' },
      { label: 'Tổng tiền', value: 'total_amount' },
      { label: 'Trạng thái', value: 'status' },
      { label: 'Ngày tạo', value: 'created_at' },
    ],
    status: [
      { label: 'Trạng thái', value: 'status' },
      { label: 'Số đơn hàng', value: 'order_count' },
      { label: 'Doanh thu', value: 'total_revenue' },
    ],
    customer: [
      { label: 'Mã khách hàng', value: 'customer_code' },
      { label: 'Khách hàng', value: 'customer' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Số đơn hàng', value: 'order_count' },
      { label: 'Tổng chi tiêu', value: 'total_spent' },
    ],
    product: [
      { label: 'Mã sản phẩm', value: 'product_code' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu sản phẩm', value: 'revenue' },
    ],
    canceled: [
      { label: 'Mã đơn hàng', value: 'order_code' },
      { label: 'Khách hàng', value: 'customer' },
      { label: 'Địa chỉ giao hàng', value: 'shipping_address' },
      { label: 'Sản phẩm trong đơn hàng', value: 'order_products' },
      { label: 'Tổng tiền', value: 'total_amount' },
      { label: 'Trạng thái', value: 'status' },
      { label: 'Ngày tạo', value: 'created_at' },
    ],
  },
  products: {
    product_list: [
      { label: 'Mã sản phẩm', value: 'product_code' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Danh mục', value: 'category' },
      { label: 'Giá bán', value: 'sale_price' },
      { label: 'Giá vốn', value: 'cost_price' },
      { label: 'Tổng số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu', value: 'revenue' },
      { label: 'Lợi nhuận', value: 'profit' },
    ],
    stock: [
      { label: 'Mã sản phẩm', value: 'product_code' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Danh mục', value: 'category' },
      { label: 'Giá bán', value: 'sale_price' },
      { label: 'Giá vốn', value: 'cost_price' },
      { label: 'Tổng số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu', value: 'revenue' },
      { label: 'Lợi nhuận', value: 'profit' },
    ],
    best_sellers: [
      { label: 'Mã sản phẩm', value: 'product_code' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Danh mục', value: 'category' },
      { label: 'Tổng số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu', value: 'revenue' },
      { label: 'Lợi nhuận', value: 'profit' },
    ],
    revenue: [
      { label: 'Mã sản phẩm', value: 'product_code' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Danh mục', value: 'category' },
      { label: 'Tổng số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu', value: 'revenue' },
      { label: 'Lợi nhuận', value: 'profit' },
    ],
    profit: [
      { label: 'Mã sản phẩm', value: 'product_code' },
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Danh mục', value: 'category' },
      { label: 'Tổng số lượng bán', value: 'quantity_sold' },
      { label: 'Doanh thu', value: 'revenue' },
      { label: 'Lợi nhuận', value: 'profit' },
    ],
  },
  customers: {
    customer_list: [
      { label: 'Mã khách hàng', value: 'customer_code' },
      { label: 'Họ tên', value: 'customer_name' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Địa chỉ', value: 'address' },
      { label: 'Tổng chi tiêu', value: 'total_spent' },
      { label: 'Số đơn hàng', value: 'order_count' },
      { label: 'Ngày tham gia', value: 'created_at' },
    ],
    vip: [
      { label: 'Mã khách hàng', value: 'customer_code' },
      { label: 'Họ tên', value: 'customer_name' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Địa chỉ', value: 'address' },
      { label: 'Tổng chi tiêu', value: 'total_spent' },
      { label: 'Số đơn hàng', value: 'order_count' },
      { label: 'Ngày tham gia', value: 'created_at' },
    ],
    new_customers: [
      { label: 'Mã khách hàng', value: 'customer_code' },
      { label: 'Họ tên', value: 'customer_name' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Địa chỉ', value: 'address' },
      { label: 'Tổng chi tiêu', value: 'total_spent' },
      { label: 'Số đơn hàng', value: 'order_count' },
      { label: 'Ngày tham gia', value: 'created_at' },
    ],
    purchase_history: [
      { label: 'Mã khách hàng', value: 'customer_code' },
      { label: 'Họ tên', value: 'customer_name' },
      { label: 'Số điện thoại', value: 'phone' },
      { label: 'Địa chỉ', value: 'address' },
      { label: 'Tổng chi tiêu', value: 'total_spent' },
      { label: 'Số đơn hàng', value: 'order_count' },
      { label: 'Ngày tham gia', value: 'created_at' },
    ],
  },
  inventory: {
    incoming: [
      { label: 'Nguyên liệu', value: 'ingredient_name' },
      { label: 'Loại giao dịch', value: 'transaction_type' },
      { label: 'Số lượng', value: 'quantity' },
      { label: 'Giá nhập', value: 'cost_price' },
      { label: 'Ghi chú', value: 'note' },
      { label: 'Ngày giao dịch', value: 'transaction_date' },
    ],
    outgoing: [
      { label: 'Nguyên liệu', value: 'ingredient_name' },
      { label: 'Loại giao dịch', value: 'transaction_type' },
      { label: 'Số lượng', value: 'quantity' },
      { label: 'Ghi chú', value: 'note' },
      { label: 'Ngày giao dịch', value: 'transaction_date' },
    ],
    in_out_stock: [
      { label: 'Nguyên liệu', value: 'ingredient_name' },
      { label: 'Loại giao dịch', value: 'transaction_type' },
      { label: 'Số lượng', value: 'quantity' },
      { label: 'Giá nhập', value: 'cost_price' },
      { label: 'Ghi chú', value: 'note' },
      { label: 'Ngày giao dịch', value: 'transaction_date' },
    ],
    history: [
      { label: 'Nguyên liệu', value: 'ingredient_name' },
      { label: 'Loại giao dịch', value: 'transaction_type' },
      { label: 'Số lượng', value: 'quantity' },
      { label: 'Giá nhập', value: 'cost_price' },
      { label: 'Ghi chú', value: 'note' },
      { label: 'Ngày giao dịch', value: 'transaction_date' },
    ],
  },
  ingredients: {
    ingredient_list: [
      { label: 'Tên nguyên liệu', value: 'ingredient_name' },
      { label: 'Đơn vị', value: 'unit' },
      { label: 'Tồn kho hiện tại', value: 'stock' },
      { label: 'Giá trung bình', value: 'avg_cost' },
      { label: 'Tổng giá trị tồn kho', value: 'stock_value' },
    ],
    stock: [
      { label: 'Tên nguyên liệu', value: 'ingredient_name' },
      { label: 'Đơn vị', value: 'unit' },
      { label: 'Tồn kho hiện tại', value: 'stock' },
      { label: 'Giá trung bình', value: 'avg_cost' },
      { label: 'Tổng giá trị tồn kho', value: 'stock_value' },
    ],
    low_stock: [
      { label: 'Tên nguyên liệu', value: 'ingredient_name' },
      { label: 'Đơn vị', value: 'unit' },
      { label: 'Tồn kho hiện tại', value: 'stock' },
      { label: 'Giá trung bình', value: 'avg_cost' },
      { label: 'Tổng giá trị tồn kho', value: 'stock_value' },
    ],
    incoming_history: [
      { label: 'Tên nguyên liệu', value: 'ingredient_name' },
      { label: 'Đơn vị', value: 'unit' },
      { label: 'Số lượng', value: 'stock' },
      { label: 'Giá trung bình', value: 'avg_cost' },
      { label: 'Tổng giá trị tồn kho', value: 'stock_value' },
      { label: 'Ngày giao dịch', value: 'transaction_date' },
    ],
    outgoing_history: [
      { label: 'Tên nguyên liệu', value: 'ingredient_name' },
      { label: 'Đơn vị', value: 'unit' },
      { label: 'Số lượng', value: 'stock' },
      { label: 'Giá trung bình', value: 'avg_cost' },
      { label: 'Tổng giá trị tồn kho', value: 'stock_value' },
      { label: 'Ngày giao dịch', value: 'transaction_date' },
    ],
  },
  recipes: {
    recipe_list: [
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Nguyên liệu', value: 'ingredients' },
    ],
    recipe_details: [
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Nguyên liệu', value: 'ingredients' },
      { label: 'Định lượng', value: 'quantity' },
      { label: 'Đơn vị', value: 'unit' },
      { label: 'Giá trung bình nguyên liệu', value: 'avg_cost' },
      { label: 'Chi phí nguyên liệu', value: 'ingredient_cost' },
    ],
    ingredient_cost: [
      { label: 'Tên sản phẩm', value: 'product_name' },
      { label: 'Nguyên liệu', value: 'ingredients' },
      { label: 'Định lượng', value: 'quantity' },
      { label: 'Đơn vị', value: 'unit' },
      { label: 'Giá trung bình nguyên liệu', value: 'avg_cost' },
      { label: 'Chi phí nguyên liệu', value: 'ingredient_cost' },
    ],
  },
};

const getColumnLetter = (col: number) => {
  let letter = '';
  while (col > 0) {
    const remainder = (col - 1) % 26;
    letter = String.fromCharCode(65 + remainder) + letter;
    col = Math.floor((col - 1) / 26);
  }
  return letter;
};

const exportExcelReport = async (
  title: string,
  selectedFields: ReportField[],
  rows: any[],
  startDate?: string,
  endDate?: string
) => {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(title);
  const lastColumn = getColumnLetter(selectedFields.length || 1);

  worksheet.mergeCells(`A1:${lastColumn}1`);
  const titleCell = worksheet.getCell('A1');
  titleCell.value = title;
  titleCell.font = { bold: true, size: 18 };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.addRow([]);
  worksheet.addRow([`Từ ngày: ${startDate || ''}`]);
  worksheet.addRow([`Đến ngày: ${endDate || ''}`]);
  worksheet.addRow([`Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}`]);
  worksheet.addRow([]);

  const headerRow = worksheet.addRow(selectedFields.map((field) => field.label));
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF52C41A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      right: { style: 'thin' },
      bottom: { style: 'thin' },
    };
  });

  rows.forEach((row) => {
    const values = selectedFields.map((field) => {
      const value = row[field.value];
      if (value === null || typeof value === 'undefined') return '';
      if (typeof value === 'object') return JSON.stringify(value);
      return value;
    });
    worksheet.addRow(values);
  });

  const headerRowNumber = headerRow.number;
  worksheet.eachRow((row) => {
    row.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        right: { style: 'thin' },
        bottom: { style: 'thin' },
      };

      if (typeof cell.value === 'number') {
        const headerText = worksheet.getRow(headerRowNumber).getCell(cell.col).value?.toString() || '';
        if (/(doanh thu|tổng tiền|tổng chi|giá|chi phí|giá bán|giá vốn)/i.test(headerText)) {
          cell.numFmt = '#,##0';
        }
      }
    });
  });

  worksheet.columns.forEach((column) => {
    let maxLength = 10;
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      const value = cell.value;
      const length = value ? value.toString().length : 0;
      if (length > maxLength) {
        maxLength = length;
      }
    });
    column.width = maxLength + 5;
  });

  worksheet.views = [{ state: 'frozen', ySplit: headerRowNumber }];

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  saveAs(blob, `${title.replace(/\s+/g, '_')}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`);
};

// Những nhóm báo cáo thật sự dùng khoảng ngày ở phía server.
//
// Trước đây ô chọn ngày chỉ hiện với 3 nhóm, nhưng openReportModal lại gán sẵn
// dateRange = [đầu tháng, cuối tháng] cho MỌI nhóm. Antd Form vẫn giữ giá trị
// của field không được render, nên ngày vẫn bị gửi lên - khiến "Danh sách khách
// hàng" âm thầm chỉ ra khách đăng ký trong tháng này, còn khách cũ thì biến mất
// mà người dùng không hề biết. Giờ danh sách này quyết định cả hai việc: hiện ô
// chọn ngày, VÀ có gửi ngày lên server hay không.
const REPORTS_WITH_DATE_RANGE = ['revenue', 'orders', 'inventory', 'products', 'customers', 'ingredients', 'branches', 'customer_cost'];

// Gợi ý ý nghĩa khoảng ngày cho từng nhóm, vì cùng một ô lịch nhưng mỗi báo cáo
// hiểu một kiểu - không nói rõ thì người dùng dễ tưởng mình lọc nhầm.
const DATE_RANGE_HINT: Record<string, string> = {
  revenue: 'Lọc theo ngày tạo đơn. Chỉ tính đơn đã hoàn thành.',
  orders: 'Lọc theo ngày tạo đơn, gồm mọi trạng thái bạn chọn bên dưới.',
  inventory: 'Lọc theo ngày phát sinh giao dịch nhập/xuất kho.',
  products: 'Lọc số bán ra trong kỳ. Sản phẩm bán 0 cái vẫn hiện, ghi số 0.',
  customers: 'Lọc số đơn của khách trong kỳ. Danh sách khách vẫn hiện đầy đủ, trừ báo cáo "Khách hàng mới" lọc theo ngày đăng ký.',
  ingredients: 'Chỉ áp dụng cho hai báo cáo lịch sử nhập/xuất. Tồn kho luôn là số hiện tại.',
  branches: 'Lọc theo ngày tạo đơn. Chỉ tính đơn đã hoàn thành.',
  customer_cost: 'Lọc theo ngày tạo đơn. Chỉ tính đơn đã hoàn thành. Chênh lệch ship âm nghĩa là cửa hàng đang bù lỗ vận chuyển.',
};

const formatCell = (value: any, fieldKey: string) => {
  if (value === null || typeof value === 'undefined' || value === '') return '—';
  if (/(revenue|price|cost|spent|profit|amount|value|doanh_thu|ship_|gia_von|vat_tu|loi_nhuan|chenh_lech)/i.test(fieldKey) && !isNaN(Number(value))) {
    return `${Number(value).toLocaleString('vi-VN')} đ`;
  }
  if (/(created_at|transaction_date)/i.test(fieldKey)) {
    return dayjs(value).isValid() ? dayjs(value).format('DD/MM/YYYY HH:mm') : String(value);
  }
  if (typeof value === 'number') return value.toLocaleString('vi-VN');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

function Reports() {
  const [activeReport, setActiveReport] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [form] = Form.useForm();
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Kết quả xem trước: người dùng thấy số ngay trên màn hình rồi mới quyết định
  // có tải file hay không, thay vì phải mở Excel chỉ để đọc một con số.
  const [preview, setPreview] = useState<{ rows: any[]; fields: ReportField[]; params: Record<string, any> } | null>(null);

  const reportConfig = useMemo(() => {
    return activeReport ? reportOptions[activeReport as keyof typeof reportOptions] : null;
  }, [activeReport]);

  // useWatch thay cho form.getFieldValue('type'): getFieldValue không kích hoạt
  // render lại, nên danh sách "Thông tin xuất" từng không đổi theo loại báo cáo
  // cho tới khi có thứ khác tình cờ làm component render.
  const watchedType = Form.useWatch('type', form);
  const selectedType = watchedType || reportConfig?.radioOptions?.[0]?.value;

  const getFieldOptions = (reportKey: string, type?: string) => {
    if (!reportKey) return [];
    if (type && reportFieldsByType[reportKey]?.[type]) {
      return reportFieldsByType[reportKey][type];
    }
    return reportOptions[reportKey]?.fields ?? [];
  };

  const openReportModal = (reportKey: string) => {
    const config = reportOptions[reportKey as keyof typeof reportOptions];
    const initialType = config.radioOptions?.[0]?.value;
    const initialFields = getFieldOptions(reportKey, initialType);

    setActiveReport(reportKey);
    setModalVisible(true);
    setPreview(null);
    form.resetFields();
    form.setFieldsValue({
      dateRange: [dayjs().startOf('month'), dayjs().endOf('month')],
      type: initialType,
      fields: initialFields.map((field) => field.value),
      filterStatus: ['completed', 'pending', 'canceled'],
      vipThreshold: 1000000,
      format: 'excel',
    });
  };

  const handleFormValuesChange = (changedValues: any, allValues: any) => {
    if (!activeReport) return;

    // Bất kỳ thay đổi nào cũng làm kết quả xem trước cũ không còn đúng nữa.
    setPreview(null);

    if (changedValues.type) {
      const typeFields = getFieldOptions(activeReport, changedValues.type);
      const currentFields = allValues.fields || [];
      const validFields = currentFields.filter((fieldValue: string) =>
        typeFields.some((field) => field.value === fieldValue)
      );

      if (validFields.length > 0) {
        form.setFieldsValue({ fields: validFields });
      } else {
        form.setFieldsValue({ fields: typeFields.map((field) => field.value) });
      }
    }
  };

  // Chỉ gửi những tham số mà server thật sự dùng. Ngày chỉ đi kèm khi nhóm báo
  // cáo này có ô chọn ngày - xem chú thích ở REPORTS_WITH_DATE_RANGE.
  const buildParams = (values: any) => {
    const params: Record<string, any> = { type: values.type };

    if (REPORTS_WITH_DATE_RANGE.includes(activeReport ?? '') && values.dateRange?.length === 2) {
      params.startDate = values.dateRange[0].format('YYYY-MM-DD');
      params.endDate = values.dateRange[1].format('YYYY-MM-DD');
    }
    if (activeReport === 'orders' && values.filterStatus) {
      params.filterStatus = values.filterStatus;
    }
    if (activeReport === 'customers' && values.type === 'vip') {
      params.vipThreshold = values.vipThreshold;
    }
    return params;
  };

  const describeError = (error: any, fallback: string) => {
    if (error?.code === 'ECONNABORTED' || !error?.response) {
      return 'Không nhận được phản hồi từ máy chủ. Máy chủ có thể đang khởi động (~30 giây) hoặc mạng bị gián đoạn — vui lòng thử lại.';
    }
    return error?.response?.data?.error || error?.response?.data?.message || fallback;
  };

  // Bước 1: lấy dữ liệu và hiện lên màn hình.
  const handlePreview = async (values: any) => {
    if (!activeReport || !reportConfig) {
      message.error('Loại báo cáo không hợp lệ. Vui lòng chọn lại.');
      return;
    }

    try {
      setLoadingPreview(true);
      const params = buildParams(values);
      const rows = await reportAPI.getReport(activeReport, params);

      const availableFields = getFieldOptions(activeReport, values.type);
      const selectedFields = availableFields.filter((f) => values.fields?.includes(f.value));

      if (!rows || rows.length === 0) {
        setPreview({ rows: [], fields: selectedFields, params });
        message.info('Khoảng thời gian hoặc bộ lọc này chưa có dữ liệu. Thử nới rộng khoảng ngày xem sao.');
        return;
      }

      setPreview({ rows, fields: selectedFields, params });
    } catch (error: any) {
      console.error('Preview report error', error);
      message.error(describeError(error, 'Không lấy được dữ liệu báo cáo.'));
    } finally {
      setLoadingPreview(false);
    }
  };

  // Bước 2: xuất đúng dữ liệu vừa xem, không gọi lại server.
  const handleDownload = async () => {
    if (!preview || !reportConfig || preview.rows.length === 0) return;
    try {
      setExporting(true);
      await exportExcelReport(
        reportConfig.title,
        preview.fields,
        preview.rows,
        preview.params.startDate,
        preview.params.endDate
      );
      message.success(`Đã tải file Excel (${preview.rows.length} dòng)`);
    } catch (error: any) {
      console.error('Export report error', error);
      message.error('Không tạo được file Excel. Vui lòng thử lại.');
    } finally {
      setExporting(false);
    }
  };

  // Trước đây mỗi nhóm báo cáo lặp lại gần như cùng một khối JSX, khác nhau đúng
  // một hai ô. Hai trong số đó - "Danh mục" (Thức ăn/Thức uống) và "Sản phẩm"
  // (Bánh mì/Trà sữa) - là danh sách gõ cứng, không lấy từ dữ liệu cửa hàng, và
  // server cũng không hề đọc tới. Người dùng chọn "Thức uống" rồi xuất ra file
  // đầy đủ mọi sản phẩm và tưởng hệ thống hỏng. Đã bỏ hẳn hai ô đó.
  const renderSpecificFields = () => {
    if (!activeReport) return null;

    const fieldOptions = getFieldOptions(activeReport, selectedType);

    return (
      <>
        <Form.Item label="Loại báo cáo" name="type">
          <Radio.Group options={reportConfig?.radioOptions} optionType="button" buttonStyle="solid" />
        </Form.Item>

        {activeReport === 'orders' && (
          <Form.Item
            label={
              <Space size={6}>
                Bộ lọc — Trạng thái
                <Tooltip title="Bỏ chọn hết nghĩa là lấy tất cả trạng thái. Riêng báo cáo 'Đơn hàng bị hủy' luôn chỉ lấy đơn đã hủy.">
                  <QuestionCircleOutlined style={{ color: '#94a3b8' }} />
                </Tooltip>
              </Space>
            }
            name="filterStatus"
          >
            <Checkbox.Group options={reportConfig?.filters || []} />
          </Form.Item>
        )}

        {activeReport === 'customers' && selectedType === 'vip' && (
          <Form.Item
            label={
              <Space size={6}>
                Khách VIP là khách chi tiêu từ
                <Tooltip title="Tính trên tổng chi tiêu tích lũy của khách từ trước đến nay, không phải chi tiêu trong khoảng ngày đang chọn.">
                  <QuestionCircleOutlined style={{ color: '#94a3b8' }} />
                </Tooltip>
              </Space>
            }
            name="vipThreshold"
          >
            <InputNumber
              style={{ width: '100%' }}
              min={0}
              addonAfter="đ"
              formatter={(value) => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
              parser={(value) => Number(`${value}`.replace(/,/g, '')) as any}
            />
          </Form.Item>
        )}

        <Form.Item
          label="Thông tin xuất"
          name="fields"
          rules={[{ required: true, message: 'Vui lòng chọn tối thiểu 1 thông tin' }]}
        >
          <Checkbox.Group options={fieldOptions} />
        </Form.Item>
      </>
    );
  };

  return (
    <div style={{ padding: '0 24px 24px 24px', minHeight: '100vh' }}>
      <Title level={3} style={{ marginBottom: 24 }}>BÁO CÁO & XUẤT DỮ LIỆU</Title>
      <Row gutter={[16, 16]}>
        {cardItems.map((item) => (
          <Col key={item.key} xs={24} sm={12} md={8} lg={8} xl={6}>
            <Card
              hoverable
              onClick={() => openReportModal(item.key)}
              style={{ cursor: 'pointer', minHeight: 150 }}
              styles={{ body: { display: 'flex', flexDirection: 'column', justifyContent: 'space-between' } }}
            >
              <div style={{ fontSize: 30, color: '#16a34a' }}>{item.icon}</div>
              <div>
                <Title level={5} style={{ margin: 0 }}>{item.label}</Title>
              </div>
            </Card>
          </Col>
        ))}
      </Row>

      <Modal
        title={reportConfig?.title}
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        footer={null}
        width={760}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            dateRange: [dayjs().startOf('month'), dayjs().endOf('month')],
            type: reportConfig?.radioOptions?.[0]?.value,
            fields: activeReport ? getFieldOptions(activeReport, reportConfig?.radioOptions?.[0]?.value).map((field) => field.value) : [],
            filterStatus: ['completed', 'pending', 'canceled'],
            vipThreshold: 1000000,
          }}
          onValuesChange={handleFormValuesChange}
          onFinish={handlePreview}
        >
          {REPORTS_WITH_DATE_RANGE.includes(activeReport ?? '') && (
            <Form.Item
              label={
                <Space size={6}>
                  Khoảng thời gian
                  <Tooltip title={DATE_RANGE_HINT[activeReport ?? '']}>
                    <QuestionCircleOutlined style={{ color: '#94a3b8' }} />
                  </Tooltip>
                </Space>
              }
              name="dateRange"
            >
              <RangePicker style={{ width: '100%' }} format="DD/MM/YYYY" allowClear />
            </Form.Item>
          )}

          {renderSpecificFields()}

          <Form.Item>
            <Space style={{ display: 'flex', justifyContent: 'flex-end', width: '100%' }}>
              <Button onClick={() => setModalVisible(false)}>Đóng</Button>
              <Button
                type="primary"
                htmlType="submit"
                icon={<EyeOutlined />}
                loading={loadingPreview}
              >
                {preview ? 'Xem lại' : 'Xem kết quả'}
              </Button>
            </Space>
          </Form.Item>
        </Form>

        {/* Xem trước trên màn hình rồi mới tải file: phần lớn lần dùng chỉ là để
            liếc một con số, không đáng phải mở Excel. */}
        {preview && (
          <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 16 }}>
            {preview.rows.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  <span>
                    Không có dữ liệu khớp với lựa chọn này.
                    <br />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Thử nới rộng khoảng ngày, hoặc bỏ bớt bộ lọc trạng thái.
                    </Text>
                  </span>
                }
              />
            ) : (
              <>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <Text type="secondary">
                    {preview.rows.length} dòng
                    {preview.params.startDate && ` · ${dayjs(preview.params.startDate).format('DD/MM/YYYY')} – ${dayjs(preview.params.endDate).format('DD/MM/YYYY')}`}
                    {preview.rows.length > 20 && ' · đang xem 20 dòng đầu'}
                  </Text>
                  <Button
                    type="primary"
                    icon={<FileExcelOutlined />}
                    onClick={handleDownload}
                    loading={exporting}
                  >
                    Tải file Excel
                  </Button>
                </div>
                <Table
                  size="small"
                  bordered
                  rowKey={(_, index) => String(index)}
                  pagination={false}
                  scroll={{ x: 'max-content', y: 320 }}
                  dataSource={preview.rows.slice(0, 20)}
                  columns={preview.fields.map((field) => ({
                    title: field.label,
                    dataIndex: field.value,
                    key: field.value,
                    render: (value: any) => formatCell(value, field.value),
                  }))}
                />
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

export default Reports;
