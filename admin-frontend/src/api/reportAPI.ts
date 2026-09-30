import axiosClient from './axiosClient';

const endpoint = '/reports';

// Một "xô" số liệu của một ngày. Các trường tài chính là tùy chọn vì server cắt
// bỏ chúng với tài khoản nhân viên (xem getDailySummary ở backend).
export interface DailyBucket {
  doanh_thu: number | string;
  so_don: number;
  trung_binh_don: number | string;
  loi_nhuan?: number | string;
  gia_von?: number | string;
  vat_tu?: number | string;
  phi_ship?: number | string;
}

export interface DailySummary {
  date: string;
  branch_id: number | null;
  role?: string;
  today: DailyBucket;
  yesterday: DailyBucket;
  last_week: DailyBucket;
  hourly: { hour: number; revenue: number | string; orders: number }[];
  top_products: { product_name: string; quantity_sold: number; revenue: number | string }[];
  low_stock: { ingredient_name: string; stock: number; warning_threshold: number; unit?: string }[];
}

export interface DashboardSummary {
  period: string;
  branch_id: number | null;
  orders: { total: number; pending: number; revenue?: number | string; profit?: number | string };
  counts: {
    total_products: number;
    total_ingredients: number;
    low_stock: number;
    total_customers: number;
    new_customers: number;
  };
  recent_orders: {
    id: number; order_code: string; status: string;
    total_price: number | string; created_at: string; customer_name: string;
  }[];
  best_sellers: { name: string; image_url: string | null; sold_count: number }[];
  revenue_chart: { date: string; revenue: number | string }[];
  alerts?: {
    stale_pending_minutes: number;
    stale_pending: {
      id: number; order_code: string; created_at: string;
      total_price: number | string; waiting_minutes: number;
    }[];
    low_stock: { ingredient_name: string; stock: number; warning_threshold: number; unit?: string }[];
  };
}

export interface DataHealth {
  missing_recipe: { id: number; product_name: string; variant_name: string; price: number; sold_30d: number }[];
  zero_avg_price: { id: number; name: string; stock_quantity: number }[];
  missing_shipping_fee: { id: number; order_code: string; created_at: string; total_price: number; shipping_fee: number }[];
  unit_mismatch: { ingredient_name: string; blocked_count: number; blocked_variants: string[] }[];
  zero_cost_orders: { n: number; doanh_thu: number | string };
  total_issues: number;
}

// Một dòng phí ship + chi phí, gộp theo khách và/hoặc theo ngày.
export interface CustomerCostRow {
  /** Có khi gộp theo ngày. */
  date?: string;
  /** Có khi gộp theo khách. */
  customer_name?: string;
  phone?: string;
  address?: string;
  so_don: number;
  doanh_thu: number | string;
  /** Phí ship THU của khách. */
  ship_thu: number | string;
  /** Phí ship TRẢ cho shipper. */
  ship_tra: number | string;
  /** thu − trả. Âm nghĩa là cửa hàng đang bù lỗ tiền vận chuyển. */
  ship_chenh_lech: number | string;
  gia_von: number | string;
  vat_tu: number | string;
  loi_nhuan: number | string;
}

export const reportAPI = {
  getReport: async (reportKey: string, params: Record<string, any>) => {
    const res = await axiosClient.get(`${endpoint}/${reportKey}`, { params });
    return res.data;
  },

  // Tổng kết một ngày kinh doanh trong đúng một lượt gọi. Server tính sẵn mọi
  // thứ (doanh thu, lợi nhuận thật, giờ cao điểm, món bán chạy) thay vì tải toàn
  // bộ đơn hàng về rồi cộng bằng JavaScript trên máy người dùng.
  getDailySummary: async (date: string): Promise<DailySummary> => {
    const res = await axiosClient.get(`${endpoint}/daily-summary`, { params: { date } });
    return res.data;
  },

  // Mọi con số của trang chủ, tính sẵn ở database. Thay cho việc tải về toàn bộ
  // đơn hàng + sản phẩm + nguyên liệu + khách hàng rồi cộng trong trình duyệt.
  getDashboardSummary: async (params: { period: string; q?: string }): Promise<DashboardSummary> => {
    const res = await axiosClient.get(`${endpoint}/dashboard-summary`, { params });
    return res.data;
  },

  // Những chỗ khiến SỐ LIỆU BỊ SAI mà hệ thống không báo lỗi - ví dụ món chưa có
  // công thức thì bán ra không trừ kho và giá vốn ghi 0.
  getDataHealth: async (): Promise<DataHealth> => {
    const res = await axiosClient.get(`${endpoint}/data-health`);
    return res.data;
  },

  // Phí ship và chi phí, gộp theo ngày / theo khách / theo cả hai.
  getCustomerCost: async (params: {
    type: 'by_customer_day' | 'by_customer' | 'by_day';
    startDate?: string;
    endDate?: string;
  }): Promise<CustomerCostRow[]> => {
    const res = await axiosClient.get(`${endpoint}/customer_cost`, { params });
    return res.data;
  },
};

export default reportAPI;
