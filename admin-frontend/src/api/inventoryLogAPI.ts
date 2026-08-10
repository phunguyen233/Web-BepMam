import axios from "./axiosClient";
import { InventoryLog } from "../types";

export const inventoryLogAPI = {
  getAll: async (): Promise<InventoryLog[]> => {
    const res = await axios.get("/inventory-logs");
    return res.data;
  },

  getById: async (id: number): Promise<InventoryLog> => {
    const res = await axios.get(`/inventory-logs/${id}`);
    return res.data;
  },

  create: async (payload: { ingredient_id: number; change_type: 'import' | 'export' | 'adjust'; quantity: number; note?: string }): Promise<InventoryLog> => {
    const res = await axios.post("/inventory-logs", payload);
    return res.data;
  },

  delete: async (id: number) => {
    const res = await axios.delete(`/inventory-logs/${id}`);
    return res.data;
  },
};

export default inventoryLogAPI;
