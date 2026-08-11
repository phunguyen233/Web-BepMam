export interface Promotion {
  id?: number;
  code: string;
  name: string;
  description?: string | null;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  max_discount_amount?: number | null;
  min_order_amount?: number;
  usage_limit?: number | null;
  used_count?: number;
  start_at: string;
  end_at: string;
  is_active?: boolean;
  shop_id?: number;
  created_at?: string;
}
