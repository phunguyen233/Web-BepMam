import axiosClient from "./axiosClient";
import { ProductVariant } from "../types/Product";

export const productVariantAPI = {
  getAll: async (productId?: number): Promise<ProductVariant[]> => {
    const res = await axiosClient.get("/product-variants", {
      params: productId ? { product_id: productId } : undefined,
    });
    return res.data;
  },

  getById: async (id: number): Promise<ProductVariant> => {
    const res = await axiosClient.get(`/product-variants/${id}`);
    return res.data;
  },

  create: async (data: Partial<ProductVariant>): Promise<ProductVariant> => {
    const res = await axiosClient.post("/product-variants", data);
    return res.data;
  },

  update: async (id: number, data: Partial<ProductVariant>): Promise<ProductVariant> => {
    const res = await axiosClient.put(`/product-variants/${id}`, data);
    return res.data;
  },

  delete: async (id: number) => {
    const res = await axiosClient.delete(`/product-variants/${id}`);
    return res.data;
  },

  toggle: async (id: number): Promise<ProductVariant> => {
    const res = await axiosClient.patch(`/product-variants/${id}/toggle`);
    return res.data;
  },

  // { [product_variant_id]: boolean } - whether current ingredient stock covers making 1 unit
  // right now. Only variants with a recipe are included.
  getStockSufficiency: async (): Promise<Record<number, boolean>> => {
    const res = await axiosClient.get("/product-variants/stock-sufficiency");
    return res.data;
  },
};

export default productVariantAPI;
