import axios from "./axiosClient";

export interface Branch {
  id: number;
  shop_id: number;
  code: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  is_active: boolean;
  is_default: boolean;
  created_at?: string;
}

export const branchAPI = {
  getAll: async (): Promise<Branch[]> => {
    const res = await axios.get(`/branches`);
    return res.data;
  },
  create: async (payload: { code: string; name: string; phone?: string; email?: string; address?: string; copy_options?: string[] }): Promise<Branch> => {
    const res = await axios.post(`/branches`, payload);
    return res.data;
  },
  update: async (id: number, payload: { code?: string; name?: string; phone?: string; email?: string; address?: string; is_active?: boolean }): Promise<Branch> => {
    const res = await axios.put(`/branches/${id}`, payload);
    return res.data;
  },
  setDefault: async (id: number): Promise<Branch> => {
    const res = await axios.put(`/branches/${id}/set-default`, {});
    return res.data;
  },
  delete: async (id: number) => {
    const res = await axios.delete(`/branches/${id}`);
    return res.data;
  },
};

export default branchAPI;
