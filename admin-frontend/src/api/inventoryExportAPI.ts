import axiosClient from "./axiosClient";

export type ExportType = 'manual' | 'order' | 'damage' | 'expired' | 'adjust' | 'production' | 'other';
export type ExportReason = 'normal' | 'expired' | 'damaged' | 'lost' | 'adjust' | 'other';
export type ExportSourceType = 'ingredient' | 'ingredient_packaging' | 'packaging_material';

export interface InventoryExportItem {
  id?: number;
  export_id?: number;
  ingredient_id?: number | null;
  packaging_material_id?: number | null;
  ingredient_name?: string;
  packaging_material_name?: string;
  source_type: ExportSourceType;
  quantity: number;
  unit_id: number;
  unit_symbol?: string;
  base_quantity?: number;
  unit_cost?: number;
  total_cost?: number;
  export_reason?: ExportReason;
  note?: string;
}

export interface InventoryExport {
  id?: number;
  export_code?: string;
  shop_id?: number;
  order_id?: number | null;
  order_code?: string;
  export_type: ExportType;
  reason?: string | null;
  note?: string | null;
  created_by?: number | null;
  created_by_name?: string;
  created_at?: string;
  items?: InventoryExportItem[];
}

export const inventoryExportAPI = {
  getAll: async (): Promise<InventoryExport[]> => {
    const res = await axiosClient.get("/inventory-exports");
    return res.data;
  },
  getById: async (id: number): Promise<InventoryExport> => {
    const res = await axiosClient.get(`/inventory-exports/${id}`);
    return res.data;
  },
  create: async (payload: {
    export_type: ExportType;
    reason?: string;
    note?: string;
    items?: { source_type: 'ingredient' | 'packaging_material'; ingredient_id?: number; packaging_material_id?: number; quantity: number; unit_id: number; export_reason?: ExportReason; note?: string }[];
    order_id?: number;
    order_items?: { order_item_id: number; quantity: number }[];
  }): Promise<InventoryExport> => {
    const res = await axiosClient.post("/inventory-exports", payload);
    return res.data;
  },
  delete: async (id: number) => {
    const res = await axiosClient.delete(`/inventory-exports/${id}`);
    return res.data;
  },
};

export default inventoryExportAPI;
