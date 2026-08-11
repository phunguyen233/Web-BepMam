import axiosClient from "./axiosClient";
import { Promotion } from "../types/Promotion";

export const promotionAPI = {
  getAll: async (): Promise<Promotion[]> => {
    const res = await axiosClient.get("/promotions");
    return res.data;
  },
  getById: async (id: number): Promise<Promotion> => {
    const res = await axiosClient.get(`/promotions/${id}`);
    return res.data;
  },
  create: async (data: Promotion): Promise<Promotion> => {
    const res = await axiosClient.post("/promotions", data);
    return res.data;
  },
  update: async (id: number, data: Promotion): Promise<Promotion> => {
    const res = await axiosClient.put(`/promotions/${id}`, data);
    return res.data;
  },
  toggle: async (id: number): Promise<Promotion> => {
    const res = await axiosClient.patch(`/promotions/${id}/toggle`);
    return res.data;
  },
  validate: async (code: string, subtotal: number): Promise<{ promotion_id: number; promotion_code: string; discount_amount: number }> => {
    const res = await axiosClient.get("/promotions/validate", { params: { code, subtotal } });
    return res.data;
  },
};

export default promotionAPI;
