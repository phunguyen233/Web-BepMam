import { Promotion } from "../types/Promotion";

export type PromotionStatus = {
  key: 'inactive' | 'exhausted' | 'upcoming' | 'expired' | 'active';
  label: string;
  color: string;
};

export const getPromotionStatus = (promo: Promotion): PromotionStatus => {
  const now = new Date();

  if (!promo.is_active) {
    return { key: 'inactive', label: 'Đã tắt', color: 'default' };
  }
  if (promo.usage_limit != null && (promo.used_count ?? 0) >= promo.usage_limit) {
    return { key: 'exhausted', label: 'Đã hết lượt', color: 'default' };
  }
  if (now < new Date(promo.start_at)) {
    return { key: 'upcoming', label: 'Sắp diễn ra', color: 'blue' };
  }
  if (now > new Date(promo.end_at)) {
    return { key: 'expired', label: 'Đã hết hạn', color: 'red' };
  }
  return { key: 'active', label: 'Đang diễn ra', color: 'green' };
};
