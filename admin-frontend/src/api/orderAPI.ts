import axiosClient, { normalizePage } from "./axiosClient";

export interface OrderItem {
  id?: number;
  order_id?: number;
  product_id: number;
  product_name?: string;
  product_variant_id?: number;
  variant_name?: string;
  quantity: number;
  price: number;
  cost_price?: number;
  subtotal?: number;
}

export type OrderStatus = 'pending' | 'shipping' | 'completed' | 'cancelled';

export interface Order {
  id?: number;
  order_code?: string;
  customer_id?: number;
  shop_id?: number;
  shipping_address?: string;
  subtotal?: number;
  discount_amount?: number;
  shipping_fee?: number;
  actual_shipping_fee?: number | null;
  total_price?: number;
  total_cost?: number;
  total_expense?: number;
  profit?: number;
  promotion_id?: number | null;
  promotion_code?: string | null;
  status?: OrderStatus;
  created_at?: string;
  delivery_time?: string;
  order_items?: OrderItem[];
  items?: OrderItem[]; // for backward compatibility
  customer_name?: string;
  customer_phone?: string;
}

const endpoint = "/orders";

export interface OrderPage {
  data: Order[];
  total: number;
  page: number;
  limit: number;
  summary: {
    total: number;
    pending: number;
    shipping: number;
    completed: number;
    cancelled: number;
    revenue: number | string;
  };
}

export interface OrderQuery {
  page: number;
  limit: number;
  status?: string;
  /** Ngày bắt đầu theo thời gian NHẬN HÀNG, dạng YYYY-MM-DD. */
  from?: string;
  to?: string;
  q?: string;
}

export const orderAPI = {
  getAll: async (): Promise<Order[]> => {
    const res = await axiosClient.get(endpoint);
    return res.data;
  },

  // Bản có phân trang + lọc phía server. Server chỉ đổi sang định dạng
  // { data, total, summary } khi có tham số `page`, nên getAll() ở trên và
  // shop-frontend vẫn nhận về mảng như cũ.
  getPage: async (query: OrderQuery): Promise<OrderPage> => {
    const res = await axiosClient.get(endpoint, { params: query });
    const page = normalizePage<Order>(res.data, query.limit);
    return {
      ...page,
      // Backend cũ không trả summary - tự tính từ dữ liệu đang có để các thẻ
      // thống kê vẫn hiện số thay vì trống trơn.
      summary: res.data?.summary ?? {
        total: page.total,
        pending: page.data.filter((o) => o.status === 'pending').length,
        shipping: page.data.filter((o) => o.status === 'shipping').length,
        completed: page.data.filter((o) => o.status === 'completed').length,
        cancelled: page.data.filter((o) => o.status === 'cancelled').length,
        revenue: page.data.filter((o) => o.status === 'completed')
          .reduce((sum, o) => sum + (Number(o.total_price) || 0), 0),
      },
    };
  },
  getById: async (id: number): Promise<Order> => {
    const res = await axiosClient.get(`${endpoint}/${id}`);
    return res.data;
  },
  create: async (payload: {
    customer_id: number | null;
    shipping_address: string;
    promotion_code?: string | null;
    shipping_fee?: number;
    delivery_time?: string | null;
    order_items: { product_variant_id: number; quantity: number }[];
  }) => {
    const res = await axiosClient.post(endpoint, payload);
    return res.data;
  },
  update: async (id: number, payload: {
    customer_id: number | null;
    shipping_address: string;
    promotion_code?: string | null;
    shipping_fee?: number;
    delivery_time?: string | null;
    order_items: { product_variant_id: number; quantity: number }[];
  }) => {
    const res = await axiosClient.put(`${endpoint}/${id}`, payload);
    return res.data;
  },
  search: async (q: string) => {
    const res = await axiosClient.get(`${endpoint}/search`, { params: { q } });
    return res.data;
  },
  delete: async (id: number) => {
    const res = await axiosClient.delete(`${endpoint}/${id}`);
    return res.data;
  },
  updateStatus: async (
    id: number,
    trang_thai: OrderStatus,
    extra?: { actual_shipping_fee?: number | null; packaging_materials?: { packaging_material_id: number; quantity: number }[] }
  ) => {
    const res = await axiosClient.put(`${endpoint}/${id}/status`, { trang_thai, ...extra });
    return res.data;
  },
};

export default orderAPI;
