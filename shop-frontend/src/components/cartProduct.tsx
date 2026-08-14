import React, { useState } from 'react';
import { Product } from '../types/Product';
import { addToCart, pickDefaultVariant } from '../utils/cart';

interface Props {
  product: Product;
  onClose: () => void;
  onAddToCart: (product: Product) => void;
}

export default function CartProduct({ product, onClose, onAddToCart }: Props) {
  const variants = product.variants || [];
  const [selectedVariantId, setSelectedVariantId] = useState<number | undefined>(pickDefaultVariant(product)?.id);
  const selectedVariant = variants.find(v => v.id === selectedVariantId);
  const displayPrice = selectedVariant ? selectedVariant.price : product.gia_ban;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose}></div>
      <div className="relative bg-white dark:bg-gray-800 rounded-xl shadow-lg max-w-3xl w-full overflow-hidden border border-border">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-6">
          <div className="flex items-center justify-center">
            <img
              src={require('../api/imageHelper').resolveImageUrl(product.hinh_anh)}
              alt={product.ten_san_pham}
              onError={(e: any) => (e.currentTarget.src = '/placeholder.png')}
              className="w-full h-72 object-cover rounded-lg"
            />
          </div>
          <div className="p-2 flex flex-col">
            <h3 className="text-2xl font-bold mb-2 text-foreground">{product.ten_san_pham}</h3>
            <p className="text-green-600 font-bold text-xl mb-3">{Number(displayPrice).toLocaleString()}đ</p>

            {variants.length > 1 && (
              <div className="mb-4">
                <div className="text-sm text-muted-foreground mb-2">Chọn phiên bản:</div>
                <div className="flex flex-wrap gap-2">
                  {variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                        selectedVariantId === v.id
                          ? 'bg-green-600 border-green-600 text-white'
                          : 'bg-white border-gray-300 text-gray-700 hover:border-green-500'
                      }`}
                    >
                      {v.name}{v.quantity ? ` (${v.quantity}${v.unit_symbol || ''})` : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className="text-sm text-muted-foreground mb-4">{product.mo_ta || 'Chưa có mô tả cho sản phẩm này.'}</p>

            <div className="mt-auto flex gap-3">
              <button
                onClick={() => {
                  addToCart(product, selectedVariant || pickDefaultVariant(product));
                  onAddToCart(product);
                  onClose();
                }}
                className="flex-1 bg-green-600 hover:bg-green-700 text-white py-3 rounded-lg font-semibold"
              >
                Thêm giỏ hàng
              </button>
              <button
                onClick={onClose}
                className="flex-1 bg-gray-200 hover:bg-gray-300 text-gray-800 py-3 rounded-lg font-semibold"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
