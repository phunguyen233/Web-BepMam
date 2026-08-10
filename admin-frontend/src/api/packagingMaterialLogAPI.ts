import axios from "./axiosClient";

export interface PackagingMaterialLog {
  id: number;
  packaging_material_id: number;
  packaging_material_name?: string;
  change_type: 'import' | 'export' | 'adjust';
  quantity: number;
  note?: string;
  shop_id: number;
  created_at?: string;
}

export const packagingMaterialLogAPI = {
  getAll: async (): Promise<PackagingMaterialLog[]> => {
    const res = await axios.get("/packaging-material-logs");
    return res.data;
  },

  getById: async (id: number): Promise<PackagingMaterialLog> => {
    const res = await axios.get(`/packaging-material-logs/${id}`);
    return res.data;
  },

  create: async (payload: { packaging_material_id: number; change_type: 'import' | 'export' | 'adjust'; quantity: number; note?: string }): Promise<PackagingMaterialLog> => {
    const res = await axios.post("/packaging-material-logs", payload);
    return res.data;
  },

  delete: async (id: number) => {
    const res = await axios.delete(`/packaging-material-logs/${id}`);
    return res.data;
  },
};

export default packagingMaterialLogAPI;
