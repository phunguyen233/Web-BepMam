import axios from "./axiosClient";

export interface PackagingMaterialImport {
  id: number;
  packaging_material_id: number;
  packaging_material_name?: string;
  quantity: number;
  unit_id: number;
  unit_symbol?: string;
  import_price: number;
  shop_id: number;
  created_at?: string;
}

export const packagingMaterialImportAPI = {
  getAll: async (): Promise<PackagingMaterialImport[]> => {
    const res = await axios.get("/packaging-material-imports");
    return res.data;
  },

  getById: async (id: number): Promise<PackagingMaterialImport> => {
    const res = await axios.get(`/packaging-material-imports/${id}`);
    return res.data;
  },

  create: async (payload: { packaging_material_id: number; quantity: number; unit_id: number; import_price: number }): Promise<PackagingMaterialImport> => {
    const res = await axios.post("/packaging-material-imports", payload);
    return res.data;
  },

  update: async (id: number, payload: any): Promise<PackagingMaterialImport> => {
    const res = await axios.put(`/packaging-material-imports/${id}`, payload);
    return res.data;
  },

  delete: async (id: number) => {
    const res = await axios.delete(`/packaging-material-imports/${id}`);
    return res.data;
  }
};

export default packagingMaterialImportAPI;
