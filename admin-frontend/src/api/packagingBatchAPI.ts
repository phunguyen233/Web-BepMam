import axiosClient from "./axiosClient";
import { PackagingBatch, PackagingPlan } from "../types/Packaging";

export const packagingBatchAPI = {
  getAll: async (productVariantId?: number): Promise<PackagingBatch[]> => {
    const res = await axiosClient.get("/packaging-batches", {
      params: productVariantId ? { product_variant_id: productVariantId } : undefined,
    });
    return res.data;
  },

  preview: async (payload: { product_variant_id: number; quantity: number }): Promise<PackagingPlan> => {
    const res = await axiosClient.post("/packaging-batches/preview", payload);
    return res.data;
  },

  create: async (payload: { product_variant_id: number; quantity: number; note?: string; packaging_materials?: { packaging_material_id: number; quantity: number }[] }): Promise<PackagingBatch> => {
    const res = await axiosClient.post("/packaging-batches", payload);
    return res.data;
  },

  delete: async (id: number) => {
    const res = await axiosClient.delete(`/packaging-batches/${id}`);
    return res.data;
  },
};

export default packagingBatchAPI;
