import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import shopApiClient from '../api/shopApiClient';
import Breadcrumbs from '../components/Breadcrumbs';
import { ShoppingCart, Minus, Plus, Coffee, LayoutGrid, Leaf, Clock, ShieldCheck } from 'lucide-react';
import { toast } from 'react-toastify';
import { addToCart } from '../utils/cart';
import { Product as CartProductType } from '../types/Product';

interface ProductVariant {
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

interface Product {
  id: number;
  name: string;
  price: number;
  image_url: string;
  description: string;
  category_id: number;
  category_name?: string;
  ingredients?: { ingredient_name: string; quantity: number; unit_symbol: string }[];
  variants?: ProductVariant[];
}

const ProductDetails = () => {
  const { id } = useParams<{ id: string }>();
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [quantity, setQuantity] = useState(1);
  const [selectedVariantId, setSelectedVariantId] = useState<number | undefined>(undefined);
  // reviews removed - only show description

  useEffect(() => {
    // No need to read stored user here; only fetching product details

    const fetchProduct = async () => {
      try {
        // Lấy shop_id từ URL nếu có để filter hoặc tracking
        const urlParams = new URLSearchParams(window.location.search);
        const urlShopId = urlParams.get('shop_id');
        let url = `/products/${id}`;
        if (urlShopId) {
          url += `?shop_id=${urlShopId}`;
        }

        const response = await shopApiClient.get(url);
        const data: Product = response.data.data || response.data;
        setProduct(data);
        setSelectedVariantId(data.variants && data.variants.length > 0 ? data.variants[0].id : undefined);
      } catch (error) {
        console.error("Error fetching product details:", error);
      } finally {
        setLoading(false);
      }
    };

    if (id) {
      fetchProduct();
    }
  }, [id]);

  const variants = product?.variants || [];
  const selectedVariant = variants.find(v => v.id === selectedVariantId);
  const displayPrice = selectedVariant ? selectedVariant.price : (product?.price || 0);
  const displayIngredients = selectedVariant?.ingredients ?? product?.ingredients ?? [];

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat('vi-VN').format(price) + ' đ';
  };

  const handleDecrease = () => {
    if (quantity > 1) setQuantity(quantity - 1);
  };

  const handleIncrease = () => {
    setQuantity(quantity + 1);
  };

  const handleAddToCart = () => {
    if (!product) return;
    try {
      const cartProduct: CartProductType = {
        id: product.id,
        ten_san_pham: product.name,
        gia_ban: displayPrice,
        so_luong_ton: 0,
        hinh_anh: product.image_url,
        hien_thi: true,
        mo_ta: product.description,
        category_id: product.category_id,
      };
      addToCart(cartProduct, selectedVariant as any, quantity);

      toast.success(
        <div>
          <div className="font-bold text-gray-800 text-base mb-1">Thành công</div>
          <div className="text-gray-600 text-sm">Sản phẩm được thêm thành công vào giỏ hàng</div>
        </div>,
        {
          className: '!border-l-4 !border-green-500 !rounded-none !rounded-r-md',
        }
      );
    } catch (e) {
      console.error(e);
      toast.error('Có lỗi xảy ra khi thêm vào giỏ hàng.');
    }
  };

  return (
    <div className="min-h-screen flex flex-col font-primary bg-surface selection:bg-warning/30 selection:text-primary">

      <main className="flex-grow max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full py-8">
        {loading ? (
          <div className="flex justify-center items-center h-64">
             <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-danger"></div>
          </div>
        ) : !product ? (
          <div className="text-center py-16 text-text/50">
            Không tìm thấy sản phẩm.
          </div>
        ) : (
          <>
            <Breadcrumbs currentName={product?.name || undefined} />

            {/* Product Top Section */}
            <div className="flex flex-col md:flex-row gap-10 lg:gap-16 mb-10 items-start justify-center max-w-5xl mx-auto">
              {/* Product Image */}
              <div className="w-full md:w-5/12 lg:w-1/3 flex-shrink-0 mx-auto">
                <div className="aspect-[4/5] md:aspect-square w-full overflow-hidden bg-secondary/30 rounded-2xl relative shadow-sm">
                  {product.image_url ? (
                    <img
                      src={product.image_url}
                      alt={product.name}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                        const parent = (e.target as HTMLImageElement).parentElement;
                        if (parent) {
                           parent.innerHTML = '<div class="w-full h-full flex items-center justify-center text-text/30 bg-secondary/30">Không có ảnh</div>';
                        }
                      }}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-text/30 bg-secondary/30">
                      Không có ảnh
                    </div>
                  )}
                </div>
              </div>

              {/* Product Info */}
              <div className="w-full md:w-7/12 lg:w-2/3 flex flex-col items-start text-left pt-2 lg:pt-4">
                <h1 className="text-xl lg:text-2xl font-semibold text-text uppercase tracking-wider mb-4 w-full text-left">
                  {product.name}
                </h1>
                <p className="text-2xl font-bold text-green-600 mb-6 w-full text-left">
                  {formatPrice(displayPrice)}
                </p>

                {variants.length > 1 && (
                  <div className="w-full mb-6">
                    <span className="text-text font-medium block mb-2">Chọn phiên bản:</span>
                    <div className="flex flex-wrap gap-2">
                      {variants.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setSelectedVariantId(v.id)}
                          className={`px-4 py-2 rounded-full text-sm font-medium border transition-colors ${
                            selectedVariantId === v.id
                              ? 'bg-green-600 border-green-600 text-white'
                              : 'bg-white border-secondary text-text/70 hover:border-green-500'
                          }`}
                        >
                          {v.name}{v.quantity ? ` (${v.quantity}${v.unit_symbol || ''})` : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-6 mb-12">
                  <div className="flex items-center gap-4">
                    <span className="text-text font-medium">Số lượng:</span>
                    <div className="flex items-center border border-secondary rounded-full overflow-hidden bg-white">
                      <button
                        onClick={handleDecrease}
                        className="p-3 text-text hover:bg-secondary/50 transition-colors focus:outline-none"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        type="number"
                        value={quantity}
                        readOnly
                        className="w-12 text-center text-text font-medium bg-transparent border-none focus:ring-0 p-0"
                      />
                      <button
                        onClick={handleIncrease}
                        className="p-3 text-text hover:bg-secondary/50 transition-colors focus:outline-none"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <button
                    onClick={handleAddToCart}
                    className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-6 py-2.5 text-sm rounded-full font-bold transition-all shadow-md hover:shadow-lg transform hover:-translate-y-0.5"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    THÊM VÀO GIỎ
                  </button>
                </div>

                {/* Details Table */}
                <div className="text-sm w-full mt-4">
                  <div className="flex items-center py-3 border-b border-secondary/50">
                    <div className="w-44 shrink-0 flex items-center gap-1.5 font-bold text-text/80">
                      <Coffee className="w-4 h-4 text-text/60" />
                      Tên sản phẩm:
                    </div>
                    <span className="text-text/70">{product.name}</span>
                  </div>
                  <div className="flex items-center py-3 border-b border-secondary/50">
                    <div className="w-44 shrink-0 flex items-center gap-1.5 font-bold text-text/80">
                      <LayoutGrid className="w-4 h-4 text-text/60" />
                      Danh mục:
                    </div>
                    <span className="text-text/70 capitalize">{product.category_name || 'Đang cập nhật'}</span>
                  </div>
                  <div className="flex items-center py-3 border-b border-secondary/50">
                    <div className="w-44 shrink-0 flex items-center gap-1.5 font-bold text-text/80">
                      <Leaf className="w-4 h-4 text-text/60" />
                      Thành phần:
                    </div>
                    <span className="text-text/70">
                      {displayIngredients.length > 0
                        ? displayIngredients.map(i => i.ingredient_name).join(', ')
                        : 'Đang cập nhật'}
                    </span>
                  </div>
                  <div className="flex items-center py-3 border-b border-secondary/50">
                    <div className="w-44 shrink-0 flex items-center gap-1.5 font-bold text-text/80">
                      <Clock className="w-4 h-4 text-text/60" />
                      Thời gian chuẩn bị:
                    </div>
                    <span className="text-text/70">5 - 10 phút</span>
                  </div>
                  <div className="flex items-start py-3">
                    <div className="w-44 shrink-0 flex items-center gap-1.5 font-bold text-text/80">
                      <ShieldCheck className="w-4 h-4 text-text/60" />
                      Bảo quản:
                    </div>
                    <span className="text-text/70 pt-[2px]">Dùng ngon nhất trong vòng 24 giờ. Vui lòng bảo quản lạnh.</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Tabs Section */}
            <div className="border-t border-secondary pt-6 mb-16">
              <div className="max-w-4xl mx-auto">
                <h3 className="text-lg font-bold mb-4">Mô tả</h3>
                <div className="animate-fade-in text-text/80 leading-relaxed text-justify whitespace-pre-wrap">
                  {product.description || "Chưa có mô tả cho sản phẩm này."}
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
};

export default ProductDetails;
