export interface ProductVariant {
  id: number;
  product_id: number;
  name: string;
  quantity?: number | null;
  unit_id?: number | null;
  unit_symbol?: string;
  price: number;
  cost_price?: number;
  is_active?: boolean;
  ingredients?: { ingredient_name: string; quantity: number; unit_symbol: string }[];
}

export interface Product {
  id: number;
  ten_san_pham: string;
  gia_ban: number;
  so_luong_ton: number;
  hinh_anh: string;
  hien_thi: boolean;
  mo_ta?: string;
  category_id?: number;
  created_at?: string;
  variants?: ProductVariant[];
}
