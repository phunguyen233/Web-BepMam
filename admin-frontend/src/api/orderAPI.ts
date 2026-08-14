import axiosClient from "./axiosClient";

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

export const orderAPI = {
  getAll: async (): Promise<Order[]> => {
    const res = await axiosClient.get(endpoint);
    return res.data;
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
