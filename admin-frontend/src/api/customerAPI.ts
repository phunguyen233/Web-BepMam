import axiosClient, { normalizePage } from "./axiosClient";
import type { Customer } from "../types/Customer";

export type { Customer };

export interface CustomerPage {
  data: Customer[];
  total: number;
  page: number;
  limit: number;
}

export const customerAPI = {
  getAll: async (): Promise<Customer[]> => {
    const res = await axiosClient.get("/customers");
    return res.data;
  },

  // Bản có phân trang + tìm kiếm phía server. Chỉ kích hoạt khi truyền `page`,
  // nên getAll() (dùng ở ô chọn khách khi tạo đơn) vẫn trả về mảng đầy đủ.
  getPage: async (query: { page: number; limit: number; q?: string }): Promise<CustomerPage> => {
    const res = await axiosClient.get("/customers", { params: query });
    return normalizePage<Customer>(res.data, query.limit);
  },
  create: async (data: Customer) => {
    const res = await axiosClient.post("/customers", data);
    return res.data;
  },
  update: async (id: number, data: Customer) => {
    const res = await axiosClient.put(`/customers/${id}`, data);
    return res.data;
  },
  delete: async (id: number) => {
    const res = await axiosClient.delete(`/customers/${id}`);
    return res.data;
  },
  getOrders: async (id: number) => {
    const res = await axiosClient.get(`/customers/${id}/orders`);
    return res.data;
  }
};
