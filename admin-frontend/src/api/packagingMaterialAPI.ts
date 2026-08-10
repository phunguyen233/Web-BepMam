import axios from "./axiosClient";

export interface PackagingMaterial {
  id: number;
  name: string;
  unit_id: number;
  unit_name?: string;
  unit_symbol?: string;
  shop_id: number;
  stock_quantity: number;
  avg_price: number;
  created_at?: string;
}

export const packagingMaterialAPI = {
  getAll: async (): Promise<PackagingMaterial[]> => {
    const res = await axios.get(`/packaging-materials/`);
    return res.data;
  },
  add: async (payload: { name: string; unit_id: number; stock_quantity?: number; avg_price?: number }): Promise<PackagingMaterial> => {
    const res = await axios.post(`/packaging-materials/`, payload);
    return res.data;
  },
  getById: async (id: number): Promise<PackagingMaterial> => {
    const res = await axios.get(`/packaging-materials/${id}`);
    return res.data;
  },
  update: async (id: number, payload: { name: string; unit_id: number; stock_quantity?: number; avg_price?: number }): Promise<PackagingMaterial> => {
    const res = await axios.put(`/packaging-materials/${id}`, payload);
    return res.data;
  },
  delete: async (id: number) => {
    const res = await axios.delete(`/packaging-materials/${id}`);
    return res.data;
  }
};

export default packagingMaterialAPI;
