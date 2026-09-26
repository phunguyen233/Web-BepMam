import axiosClient from "./axiosClient";
import { ProductVariant } from "../types/Product";

// Tình trạng nguyên liệu của một biến thể, dùng cho ô chọn món khi lên đơn.
export interface VariantShortage {
  ingredient_id: number;
  ingredient_name: string;
  /** Cần bao nhiêu cho MỘT phần. null = đơn vị không quy đổi được (xem `reason`). */
  needed: number | null;
  available: number;
  unit: string;
  reason?: string;
}

export interface VariantStockStatus {
  /** ok = thoải mái · low = sắp hết · out = không làm được · no_recipe = chưa khai báo công thức */
  status: 'ok' | 'low' | 'out' | 'no_recipe';
  /** Làm được tối đa bao nhiêu phần. null khi chưa có công thức nên không tính được. */
  max_quantity: number | null;
  /** Trong số đó, bao nhiêu phần là túi đã đóng gói sẵn. */
  packaged_available: number;
  shortages: VariantShortage[];
}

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
  getStockSufficiency: async (): Promise<Record<number, VariantStockStatus>> => {
    const res = await axiosClient.get("/product-variants/stock-sufficiency");
    return res.data;
  },
};

export default productVariantAPI;
