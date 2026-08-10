import { Product, ProductVariant } from "../types/Product";

export interface CartItem extends Product {
  product_variant_id: number;
  variant_name?: string;
  quantity: number;
}

const CART_STORAGE_KEY = "cart";

export const getCart = (): CartItem[] => {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const setCart = (cart: CartItem[]) => {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  try { window.dispatchEvent(new Event('cartChange')); } catch {}
};

// A cart line is unique per product + variant, not just per product
export const cartItemKey = (item: { id: number; product_variant_id?: number }) =>
  `${item.id}-${item.product_variant_id ?? 'default'}`;

// Picks a sensible default variant when the caller doesn't offer a picker (e.g. quick-add buttons)
export const pickDefaultVariant = (product: Product): ProductVariant | undefined => {
  if (!product.variants || product.variants.length === 0) return undefined;
  return product.variants[0];
};

export const addToCart = (product: Product, variant: ProductVariant | undefined, quantity: number = 1): CartItem[] => {
  const cart = getCart();
  const productVariantId = variant?.id as number;
  const existing = cart.find((c) => c.id === product.id && c.product_variant_id === productVariantId);

  if (existing) {
    existing.quantity = (existing.quantity || 1) + quantity;
  } else {
    cart.push({
      ...product,
      product_variant_id: productVariantId,
      variant_name: variant?.name,
      gia_ban: variant ? variant.price : product.gia_ban,
      quantity,
    });
  }

  setCart(cart);
  return cart;
};
