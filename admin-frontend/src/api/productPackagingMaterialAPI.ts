import axiosClient from "./axiosClient";

export interface ProductPackagingMaterial {
  id?: number;
  product_variant_id: number;
  packaging_material_id: number;
  packaging_material_name?: string;
  stock_quantity?: number;
  material_unit_id?: number;
  material_unit_symbol?: string;
  quantity: number;
  unit_id: number;
  unit_symbol?: string;
  is_required?: boolean;
  created_at?: string;
}

export const productPackagingMaterialAPI = {
  getAllForVariant: async (product_variant_id: number): Promise<ProductPackagingMaterial[]> => {
    const res = await axiosClient.get("/product-packaging-materials", { params: { product_variant_id } });
    return res.data;
  },
  create: async (payload: { product_variant_id: number; packaging_material_id: number; quantity: number; unit_id: number; is_required?: boolean }): Promise<ProductPackagingMaterial> => {
    const res = await axiosClient.post("/product-packaging-materials", payload);
    return res.data;
  },
  update: async (id: number, payload: { quantity: number; unit_id: number; is_required?: boolean }): Promise<ProductPackagingMaterial> => {
    const res = await axiosClient.put(`/product-packaging-materials/${id}`, payload);
    return res.data;
  },
  delete: async (id: number) => {
    const res = await axiosClient.delete(`/product-packaging-materials/${id}`);
    return res.data;
  },
};

export default productPackagingMaterialAPI;
