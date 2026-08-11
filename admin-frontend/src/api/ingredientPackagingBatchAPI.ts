import axiosClient from "./axiosClient";
import { IngredientPackagingBatch } from "../types/Packaging";

export const ingredientPackagingBatchAPI = {
  getAll: async (ingredientId?: number): Promise<IngredientPackagingBatch[]> => {
    const res = await axiosClient.get("/ingredient-packaging-batches", {
      params: ingredientId ? { ingredient_id: ingredientId } : undefined,
    });
    return res.data;
  },

  create: async (payload: { ingredient_id: number; quantity: number; quantity_per_pack: number; unit_id: number; expires_at?: string | null }): Promise<IngredientPackagingBatch> => {
    const res = await axiosClient.post("/ingredient-packaging-batches", payload);
    return res.data;
  },

  delete: async (id: number) => {
    const res = await axiosClient.delete(`/ingredient-packaging-batches/${id}`);
    return res.data;
  },
};

export default ingredientPackagingBatchAPI;
