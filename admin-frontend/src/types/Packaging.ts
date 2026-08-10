export interface PackagingBatch {
  id: number;
  batch_code: string;
  product_variant_id: number;
  product_name?: string;
  variant_name?: string;
  volume_ml?: number | null;
  quantity: number;
  remaining_quantity: number;
  unit_cost: number;
  shop_id?: number;
  status: 'active' | 'expired' | 'cancelled';
  created_at?: string;
}

export interface PackagingPlanItem {
  ingredient_id: number;
  ingredient_name: string;
  unit_symbol?: string;
  needed_per_bag: number;
  needed_total: number;
  stock_quantity: number;
  cost_per_bag: number;
  sufficient: boolean;
}

export interface PackagingPlan {
  hasRecipe: boolean;
  items: PackagingPlanItem[];
  unitCost: number;
  sufficient: boolean;
}
