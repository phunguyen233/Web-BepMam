import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { toast } from "react-toastify";
import {
  ArrowRight, ChevronLeft, ChevronRight, Droplets, HeartPulse, Leaf, RotateCw, ShieldCheck, ShoppingCart, Sparkles,
} from "lucide-react";
import { Product } from "../types/Product";
import CartProduct from "../components/cartProduct";
import productsAPI from "../api/productsAPI";
import categoriesAPI from "../api/categoriesAPI";
import { API_KEY } from "../api/shopApiClient";
import { addToCart, pickDefaultVariant } from "../utils/cart";
import { BottleSpec, getBottleSpec } from "../components/home3d/ingredientCatalog";
import ProductPhoto3D from "../components/home3d/ProductPhoto3D";
import { hasImage, optimizeImage } from "../components/home3d/imageUtils";
import { photoWidth, preloadPhotoLayers } from "../components/home3d/photoLayers";
import "./Home.css";

type Category = { id: number; name: string };

const INGREDIENTS = [
  "Tảo spirulina", "Chuối", "Lê", "Yến mạch", "Dứa", "Táo", "Dưa leo", "Bina",
  "Hạt chia", "Nho", "Hạt điều", "Dâu", "Mâm xôi", "Xoài", "Kale", "Bơ",
];

const PROGRAMS = [
  { title: "Liệu trình Detox 6 ngày", text: 'Chỉ với 6 ngày dùng Detox ép chậm để giảm cân bạn sẽ cảm thấy cơ thể "nhẹ" đi đáng kể.', tone: "from-[#2f6b3a] to-[#16361f] text-white" },
  { title: "Liệu trình Detox 3 ngày", text: "Thon dáng an toàn tại nhà và hiệu quả trong 3 ngày nhưng vẫn đảm bảo đủ dưỡng chất nuôi cơ thể.", tone: "from-[#d9ecc6] to-[#b8d99c] text-[#16361f]" },
  { title: "Liệu trình bổ sung chất xơ", text: "Chất xơ đóng vai trò rất quan trọng trong việc duy trì sức khỏe đường tiêu hóa và điều chỉnh các chức năng cơ thể.", tone: "from-[#dbe9f4] to-[#b9d3e8] text-[#16361f]" },
  { title: "Thanh lọc thải độc (dòng M)", text: "Detox dòng M chứa các thành phần: Thơm, Táo, Dưa leo mix với các loại rau như Cần tây, Dền hoặc Bó xôi.", tone: "from-[#f6dfe3] to-[#eebfc9] text-[#16361f]" },
  { title: "Thanh lọc thải độc (dòng A)", text: "Detox dòng A chứa thành phần chính là Gừng và được kết hợp với Thơm, Táo, Dưa Leo, Dền, Cam và Cà rốt.", tone: "from-[#fbe8c6] to-[#f3cf8f] text-[#16361f]" },
];

const BENEFITS = [
  { icon: ShieldCheck, title: "Tăng cường hệ miễn dịch", text: "Liệu trình như uống nước ép, detox và sinh tố giàu vitamin, khoáng chất sẽ giúp cải thiện chức năng hệ miễn dịch." },
  { icon: HeartPulse, title: "Cải thiện hệ tiêu hóa", text: "Trong trái cây chứa nhiều chất xơ, việc nạp sinh tố sẽ giúp cải thiện hoạt động hệ tiêu hóa và tăng khả năng hấp thu dinh dưỡng." },
  { icon: Droplets, title: "Bổ sung vitamin & khoáng chất", text: "Cung cấp đầy đủ các vitamin, khoáng chất và chất dinh dưỡng giúp cải thiện giấc ngủ và tạo cảm giác tràn đầy năng lượng." },
];

const HEADLINE = [
  { text: "Uống", accent: false },
  { text: "xanh,", accent: false },
  { text: "sống", accent: false },
  { text: "nhẹ nhàng.", accent: true },
];

const formatPrice = (value: number) => `${Number(value).toLocaleString("vi-VN")} ₫`;

const StageSpinner = () => (
  <div className="absolute inset-0 flex items-center justify-center">
    <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#2f6b3a] border-t-transparent" />
  </div>
);

export default function Home() {
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("");
  const [heroIndex, setHeroIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const heroPaused = useRef(false);
  const hoverTimer = useRef<number>();
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!API_KEY) {
      console.warn("API Key không được cấu hình trong .env");
      setLoading(false);
      return;
    }
    Promise.allSettled([productsAPI.getAll(), categoriesAPI.getAll()])
      .then(([prodRes, catRes]) => {
        if (prodRes.status === "fulfilled") {
          setProducts((prodRes.value || []).map((row: any) => ({
            id: row.id,
            ten_san_pham: row.name,
            gia_ban: row.price,
            so_luong_ton: row.stock_quantity || 0,
            hinh_anh: row.image_url,
            mo_ta: row.description,
            hien_thi: row.is_active,
            category_id: row.category_id,
            created_at: row.created_at,
            variants: row.variants || [],
          })));
        } else {
          console.error("Lỗi khi lấy sản phẩm:", prodRes.reason);
        }
        if (catRes.status === "fulfilled") setCategories(catRes.value || []);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  const menu = useMemo(() => products.filter((p) => p.hien_thi), [products]);
  const specs = useMemo(() => new Map<number, BottleSpec>(menu.map((p) => [p.id, getBottleSpec(p)])), [menu]);
  const specOf = (p: Product) => specs.get(p.id) || getBottleSpec(p);

  // One tab per category name (the API key already scopes the menu to the shop's main branch).
  // Within a tab, products with a photo come first since that's what the 3D stage shows.
  const tabs = useMemo(() => {
    const groups = new Map<string, Set<number>>();
    categories.forEach((c) => {
      if (!groups.has(c.name)) groups.set(c.name, new Set());
      groups.get(c.name)!.add(c.id);
    });
    const rank = (p: Product) => (hasImage(p.hinh_anh) ? 100 : 0) + (specs.get(p.id)?.ingredients.length || 0);
    return Array.from(groups.entries())
      .map(([name, ids]) => ({
        name,
        items: menu
          .filter((p) => p.category_id !== undefined && ids.has(p.category_id))
          .sort((a, b) => rank(b) - rank(a)),
      }))
      .filter((t) => t.items.length > 0);
  }, [categories, menu, specs]);

  // The hero already cycles through the smoothies, so the explorer opens on the first category instead
  useEffect(() => {
    if (!activeTab && tabs.length > 0) setActiveTab(tabs[0].name);
  }, [tabs, activeTab]);

  // The hero only features products that have a photo, signature smoothies first
  const heroList = useMemo(() => {
    const smoothieIds = new Set(categories.filter((c) => c.name.toLowerCase() === "smoothie").map((c) => c.id));
    const withPhoto = menu.filter((p) => hasImage(p.hinh_anh));
    const signature = withPhoto.filter((p) => p.category_id !== undefined && smoothieIds.has(p.category_id));
    return [...signature, ...withPhoto.filter((p) => !signature.includes(p))].slice(0, 6);
  }, [menu, categories]);

  useEffect(() => {
    if (reduceMotion || heroList.length < 2) return;
    const timer = setInterval(() => {
      if (!heroPaused.current) setHeroIndex((i) => (i + 1) % heroList.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [heroList.length, reduceMotion]);

  const heroProduct = heroList[heroIndex % Math.max(heroList.length, 1)] || null;
  const heroSpec = heroProduct ? specOf(heroProduct) : null;
  const tabItems = useMemo(() => (tabs.find((t) => t.name === activeTab)?.items || menu).slice(0, 10), [tabs, activeTab, menu]);
  const selected = tabItems.find((p) => p.id === selectedId) || tabItems[0] || null;

  // Cut out the photos the hero cycles through and the top of the open tab before they're needed
  useEffect(() => {
    const width = photoWidth();
    preloadPhotoLayers(
      [...heroList, ...tabItems.slice(0, 4)].filter((p) => hasImage(p.hinh_anh)).map((p) => optimizeImage(p.hinh_anh, width))
    );
  }, [heroList, tabItems]);

  const openProduct = (p: Product) => navigate(`/products/details/${p.id}${window.location.search}`);

  const notifyAdded = () => {
    toast.success(
      <div>
        <div className="font-bold text-gray-800 text-base mb-1">Thành công</div>
        <div className="text-gray-600 text-sm">Sản phẩm được thêm thành công vào giỏ hàng</div>
      </div>,
      { className: "!border-l-4 !border-green-500 !rounded-none !rounded-r-md" }
    );
  };

  const handleAddToCart = (product: Product) => {
    try {
      if (!product.hien_thi) {
        toast.error("Sản phẩm hiện không có sẵn để đặt (đang ẩn).");
        return;
      }
      // Products with more than one variant (size/volume) need the picker in the quick-view modal
      if ((product.variants?.length || 0) > 1) {
        setQuickViewProduct(product);
        return;
      }
      addToCart(product, pickDefaultVariant(product));
      notifyAdded();
    } catch (err) {
      console.error("Lỗi khi thêm vào giỏ hàng:", err);
    }
  };

  // Hovering a menu row previews it; the small delay stops the stage swapping on every row the cursor crosses
  const hoverSelect = (id: number) => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setSelectedId(id), 140);
  };
  const cancelHover = () => window.clearTimeout(hoverTimer.current);

  // Below lg the stage is sticky above the list; once the rows have re-laid out, make sure the chosen row isn't hidden under it
  const selectRow = (id: number, row: HTMLElement) => {
    setSelectedId(id);
    if (window.matchMedia("(min-width: 1024px)").matches) return;
    window.setTimeout(() => {
      const stageBottom = stageRef.current?.getBoundingClientRect().bottom ?? 0;
      const top = row.getBoundingClientRect().top;
      if (top < stageBottom + 8) window.scrollBy({ top: top - stageBottom - 12, behavior: "smooth" });
    }, 320);
  };

  const stepHero = (dir: number) => {
    if (!heroList.length) return;
    setHeroIndex((i) => (i + dir + heroList.length) % heroList.length);
  };

  return (
    <div className="home3d w-full">
      {/* ================= HERO ================= */}
      <section className="bm-clip relative isolate" style={{ minHeight: "min(calc(100vh - 64px), 940px)" }}>
        <div className="bm-grid-bg absolute inset-0 -z-10" />
        <motion.div
          className="bm-orb -z-10 left-[-10%] top-[-10%] h-[45vw] w-[45vw] bg-[#b9d3e8]/70"
          animate={reduceMotion ? undefined : { x: [0, 40, 0], y: [0, 30, 0] }}
          transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.div
          className="bm-orb -z-10 right-[-12%] top-[15%] h-[40vw] w-[40vw]"
          style={{ background: heroSpec ? `${heroSpec.liquid}66` : "#c8e3a8cc", transition: "background 1s ease" }}
          animate={reduceMotion ? undefined : { x: [0, -40, 0], y: [0, 40, 0] }}
          transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.div
          className="bm-orb -z-10 bottom-[-15%] left-[30%] h-[30vw] w-[30vw] bg-[#f3c1cc]/50"
          animate={reduceMotion ? undefined : { scale: [1, 1.15, 1], opacity: [0.6, 0.9, 0.6] }}
          transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }}
        />

        {/* min-w-0 on the columns: truncated (nowrap) text would otherwise stretch the grid track past the screen */}
        <div className="mx-auto grid max-w-7xl items-center gap-4 px-5 pb-14 pt-10 sm:px-8 lg:grid-cols-[1fr_1.1fr] lg:pt-12">
          <div className="relative z-10 min-w-0">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="bm-glass inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-[#2f6b3a]"
            >
              <Leaf className="h-4 w-4" /> Thực dưỡng thuần chay
            </motion.div>

            <h1 className="mt-6 text-[clamp(2.75rem,7vw,5.75rem)] font-bold leading-[0.98] tracking-tight text-[#16361f]" style={{ perspective: 800 }}>
              {HEADLINE.map((word, i) => (
                <motion.span
                  key={word.text}
                  className={`mr-[0.22em] inline-block ${word.accent ? "font-serif-display font-semibold italic text-[#2f6b3a]" : ""}`}
                  initial={{ opacity: 0, y: 60, rotateX: -80 }}
                  animate={{ opacity: 1, y: 0, rotateX: 0 }}
                  transition={{ duration: 0.9, delay: 0.15 + i * 0.12, ease: [0.2, 0.8, 0.2, 1] }}
                  style={{ transformOrigin: "50% 100%" }}
                >
                  {word.text}
                </motion.span>
              ))}
            </h1>

            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.7 }}
              className="mt-6 max-w-lg text-base leading-relaxed text-[#16361f]/70 sm:text-lg"
            >
              Nước ép ép chậm, sữa hạt và smoothie từ trái cây tươi mỗi ngày —{" "}
              <strong className="font-semibold text-[#16361f]">100% tự nhiên</strong>, 0% đường, không hương liệu, không chất bảo quản.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.85 }}
              className="mt-8 flex flex-wrap items-center gap-3"
            >
              <a
                href="#thuc-don"
                className="group inline-flex items-center gap-2 rounded-full bg-[#16361f] px-7 py-4 font-medium text-white shadow-xl shadow-[#16361f]/25 transition-all hover:-translate-y-0.5 hover:bg-[#2f6b3a]"
              >
                Khám phá thực đơn
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </a>
              <a
                href="#lieu-trinh"
                className="bm-glass inline-flex items-center gap-2 rounded-full px-7 py-4 font-medium text-[#16361f] transition-all hover:-translate-y-0.5"
              >
                <Sparkles className="h-4 w-4" /> Liệu trình detox
              </a>
            </motion.div>

            <motion.dl
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, delay: 1.05 }}
              className="mt-10 grid max-w-md grid-cols-3 gap-4 border-t border-[#16361f]/10 pt-6"
            >
              {[
                { value: menu.length > 0 ? `${menu.length}+` : "—", label: "Món thuần chay" },
                { value: "0%", label: "Đường & phụ gia" },
                { value: "300mL", label: "Mỗi chai" },
              ].map((s) => (
                <div key={s.label}>
                  <dt className="font-serif-display text-3xl font-semibold text-[#16361f]">{s.value}</dt>
                  <dd className="mt-1 text-xs text-[#16361f]/60 sm:text-sm">{s.label}</dd>
                </div>
              ))}
            </motion.dl>
          </div>

          <div
            className="relative min-w-0"
            onMouseEnter={() => (heroPaused.current = true)}
            onMouseLeave={() => (heroPaused.current = false)}
            onPointerDown={() => (heroPaused.current = true)}
          >
            <div className="relative h-[420px] sm:h-[520px] lg:h-[600px]">
              {/* White halo behind the cut-out photo: its light areas are partly transparent and would pick up the coloured orbs */}
              <div className="absolute inset-[2%] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.95)_38%,rgba(255,255,255,0.6)_58%,transparent_72%)]" />
              {heroProduct ? (
                <>
                  <ProductPhoto3D product={heroProduct} liquid={heroSpec?.liquid} className="absolute inset-0" />
                  <div className="bm-glass pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[#16361f]/70">
                    <RotateCw className="h-3.5 w-3.5" /> Kéo để xoay
                  </div>
                </>
              ) : (
                loading && <StageSpinner />
              )}
            </div>

            {heroProduct && heroSpec && (
              <>
                <div className="bm-glass relative z-10 mx-auto mt-1 flex max-w-xl items-center gap-2 rounded-[28px] p-2.5 sm:gap-3 sm:p-3">
                  <button
                    type="button"
                    onClick={() => stepHero(-1)}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/70 text-[#16361f] transition hover:scale-110"
                    aria-label="Sản phẩm trước"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <div className="min-w-0 flex-1 px-1">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.div
                        key={heroProduct.id}
                        initial={{ opacity: 0, y: 12, filter: "blur(6px)" }}
                        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                        exit={{ opacity: 0, y: -12, filter: "blur(6px)" }}
                        transition={{ duration: 0.35 }}
                      >
                        <div className="flex items-center gap-2">
                          <span className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white" style={{ background: heroSpec.liquid }} />
                          <h2 className="font-serif-display min-w-0 truncate text-xl font-semibold text-[#16361f] sm:text-2xl">
                            <button type="button" onClick={() => openProduct(heroProduct)} className="hover:text-[#2f6b3a]">
                              {heroProduct.ten_san_pham}
                            </button>
                          </h2>
                        </div>
                        <p className="mt-0.5 truncate text-sm text-[#16361f]/60">
                          {heroSpec.ingredients.map((i) => i.label).join(" · ")}
                        </p>
                      </motion.div>
                    </AnimatePresence>
                    <div className="mt-2 flex items-center gap-2">
                      <span className="mr-auto whitespace-nowrap font-bold text-[#2f6b3a]">{formatPrice(heroProduct.gia_ban)}</span>
                      <button
                        type="button"
                        onClick={() => openProduct(heroProduct)}
                        className="hidden items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium text-[#16361f]/70 hover:text-[#16361f] sm:inline-flex"
                      >
                        Chi tiết <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddToCart(heroProduct)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#16361f] px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-[#2f6b3a]"
                      >
                        <ShoppingCart className="h-4 w-4" /> Thêm
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => stepHero(1)}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/70 text-[#16361f] transition hover:scale-110"
                    aria-label="Sản phẩm tiếp theo"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
                <div className="mt-4 flex justify-center gap-2">
                  {heroList.map((p, i) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setHeroIndex(i)}
                      aria-label={p.ten_san_pham}
                      className={`h-2 rounded-full transition-all duration-300 ${i === heroIndex ? "w-8 bg-[#16361f]" : "w-2 bg-[#16361f]/25 hover:bg-[#16361f]/50"}`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* ================= INGREDIENT MARQUEE ================= */}
      <section className="relative py-6" aria-label="Nguyên liệu">
        <div className="-rotate-2 bg-[#16361f] py-4 text-white shadow-2xl">
          <div className="bm-marquee-track">
            {[...INGREDIENTS, ...INGREDIENTS].map((item, i) => (
              <span key={i} className="flex items-center gap-6 px-6 text-xl font-medium sm:text-2xl">
                <span className={i % 2 ? "font-serif-display italic" : ""}>{item}</span>
                <Leaf className="h-5 w-5 text-[#b8d99c]" />
              </span>
            ))}
          </div>
        </div>
        <div className="-mt-3 rotate-1 bg-[#b8d99c] py-3 text-[#16361f]">
          <div className="bm-marquee-track is-reverse">
            {[0, 1].flatMap((k) =>
              ["100% tự nhiên", "Nguyên chất", "Tinh khiết", "0% đường", "Không hương liệu", "Không chất bảo quản"].map((t) => (
                <span key={`${k}-${t}`} className="flex items-center gap-6 px-6 text-sm font-semibold uppercase tracking-[0.2em]">
                  {t} <span className="h-1.5 w-1.5 rounded-full bg-[#16361f]" />
                </span>
              ))
            )}
          </div>
        </div>
      </section>

      {/* ================= 3D MENU EXPLORER ================= */}
      <section id="thuc-don" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20 sm:px-8">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <motion.div initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7 }}>
            <p className="text-sm font-semibold uppercase tracking-[0.25em] text-[#2f6b3a]">Nhất định phải thử</p>
            <h2 className="mt-3 text-4xl font-bold leading-tight text-[#16361f] sm:text-5xl">
              Chọn một chai, <span className="font-serif-display italic text-[#2f6b3a]">xem tận nguyên liệu</span>
            </h2>
          </motion.div>
          <Link to="/products" className="group inline-flex items-center gap-2 font-medium text-[#16361f] hover:text-[#2f6b3a]">
            Xem tất cả món
            <span className="grid h-9 w-9 place-items-center rounded-full border border-[#16361f]/20 transition-all group-hover:bg-[#16361f] group-hover:text-white">
              <ArrowRight className="h-4 w-4" />
            </span>
          </Link>
        </div>

        {tabs.length > 1 && (
          // Bleeds to the screen edges on small screens so the horizontal scroll doesn't cut tabs at the padding
          <div className="-mx-5 mt-10 flex gap-2 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:px-8 lg:mx-0 lg:px-0" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.name}
                type="button"
                role="tab"
                aria-selected={activeTab === t.name}
                onClick={() => {
                  setActiveTab(t.name);
                  setSelectedId(null);
                }}
                className={`relative shrink-0 rounded-full px-5 py-2.5 text-sm font-medium transition-colors ${
                  activeTab === t.name ? "text-white" : "text-[#16361f]/70 hover:text-[#16361f]"
                }`}
              >
                {activeTab === t.name && (
                  <motion.span layoutId="home-tab-pill" className="absolute inset-0 rounded-full bg-[#16361f]" transition={{ type: "spring", stiffness: 380, damping: 32 }} />
                )}
                <span className="relative">
                  {t.name} <span className="opacity-60">({t.items.length})</span>
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Below lg the layout is a flex column so the stage can stay sticky while the list scrolls under it */}
        {loading ? (
          <div className="mt-10 h-[420px] animate-pulse rounded-[40px] bg-[#16361f]/5" />
        ) : tabItems.length === 0 ? (
          <p className="py-10 text-center text-[#16361f]/60">Chưa có sản phẩm để hiển thị.</p>
        ) : (
          <div className="mt-8 flex flex-col gap-4 lg:grid lg:grid-cols-[1fr_1.05fr] lg:gap-12">
            <div
              ref={stageRef}
              className="sticky top-[57px] z-10 -mx-5 min-w-0 bg-[#f7f5ee]/95 px-5 pb-2 pt-2 backdrop-blur sm:-mx-8 sm:px-8 lg:top-24 lg:order-last lg:mx-0 lg:self-start lg:bg-transparent lg:p-0 lg:backdrop-blur-none"
            >
              <div className="relative h-[300px] sm:h-[440px] lg:h-[620px]">
                <div className="absolute inset-[3%] rounded-full bg-[radial-gradient(circle,#ffffff_38%,rgba(255,255,255,0.65)_58%,transparent_72%)]" />
                {selected && <ProductPhoto3D product={selected} liquid={specOf(selected).liquid} className="absolute inset-0" />}
              </div>
            </div>

            <ol className="flex min-w-0 flex-col gap-1">
              {tabItems.map((p, i) => {
                const spec = specOf(p);
                const active = p.id === selected?.id;
                return (
                  <motion.li
                    key={p.id}
                    initial={{ opacity: 0, x: -24 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.5, delay: Math.min(i, 6) * 0.05 }}
                    onMouseEnter={() => hoverSelect(p.id)}
                    onMouseLeave={cancelHover}
                    className={`group rounded-3xl transition-colors ${
                      active ? "bg-white/80 shadow-[0_20px_50px_-30px_rgba(22,54,31,0.45)]" : "hover:bg-white/40"
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={active}
                      onClick={(e) => selectRow(p.id, e.currentTarget.parentElement as HTMLElement)}
                      className="flex w-full items-center gap-3 rounded-3xl px-3 py-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#2f6b3a] sm:gap-5 sm:px-5 sm:py-5"
                    >
                      <span className="font-serif-display w-6 shrink-0 text-sm italic text-[#16361f]/40 sm:text-base">{String(i + 1).padStart(2, "0")}</span>
                      <span
                        className="w-2.5 shrink-0 rounded-full transition-all duration-300"
                        style={{ background: spec.liquid, height: active ? 44 : 26 }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-lg font-semibold transition-colors sm:text-2xl ${active ? "text-[#16361f]" : "text-[#16361f]/70 group-hover:text-[#16361f]"}`}>
                          {p.ten_san_pham}
                        </span>
                        {spec.ingredients.length > 0 && (
                          <span className="mt-0.5 block truncate text-sm text-[#16361f]/50">{spec.ingredients.map((x) => x.label).join(" · ")}</span>
                        )}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-[#16361f] sm:text-base">{formatPrice(p.gia_ban)}</span>
                    </button>
                    <AnimatePresence initial={false}>
                      {active && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.3 }}
                          className="overflow-hidden"
                        >
                          {/* From sm up the buttons line up with the product name (number + colour bar + gaps); on phones that indent would push them onto two lines */}
                          <div className="flex flex-wrap gap-2 px-3 pb-5 sm:pl-[94px] sm:pr-5">
                            <button
                              type="button"
                              onClick={() => handleAddToCart(p)}
                              className="inline-flex items-center gap-2 rounded-full bg-[#16361f] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#2f6b3a]"
                            >
                              <ShoppingCart className="h-4 w-4" /> Thêm vào giỏ
                            </button>
                            <button
                              type="button"
                              onClick={() => openProduct(p)}
                              className="inline-flex items-center gap-2 rounded-full border border-[#16361f]/15 px-5 py-2.5 text-sm font-medium text-[#16361f] transition hover:bg-white"
                            >
                              Xem chi tiết <ArrowRight className="h-4 w-4" />
                            </button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.li>
                );
              })}
            </ol>
          </div>
        )}
      </section>

      {/* ================= PROGRAMS BENTO ================= */}
      <section id="lieu-trinh" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-24 sm:px-8">
        <motion.div initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7 }} className="max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-[0.25em] text-[#2f6b3a]">Liệu trình detox thon dáng</p>
          <h2 className="mt-3 text-4xl font-bold leading-tight text-[#16361f] sm:text-5xl">
            Chọn hành trình <span className="font-serif-display italic text-[#2f6b3a]">thanh lọc</span> của bạn
          </h2>
        </motion.div>

        <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:grid-rows-2" style={{ perspective: 1400 }}>
          {PROGRAMS.map((prog, i) => (
            <motion.div
              key={prog.title}
              initial={{ opacity: 0, rotateY: i % 2 ? 35 : -35, y: 40 }}
              whileInView={{ opacity: 1, rotateY: 0, y: 0 }}
              viewport={{ once: true, margin: "-80px" }}
              transition={{ duration: 0.9, delay: i * 0.08, ease: [0.2, 0.8, 0.2, 1] }}
              whileHover={reduceMotion ? undefined : { y: -8, rotateX: 4 }}
              className={`group relative flex flex-col justify-between overflow-hidden rounded-[32px] bg-gradient-to-br p-7 ${prog.tone} ${i === 0 ? "sm:col-span-2 lg:row-span-2 lg:p-10" : ""}`}
            >
              <span className={`font-serif-display font-semibold italic opacity-25 ${i === 0 ? "text-8xl" : "text-6xl"}`}>0{i + 1}</span>
              <div className="mt-8">
                <h3 className={`font-bold ${i === 0 ? "text-3xl lg:text-4xl" : "text-xl"}`}>{prog.title}</h3>
                <p className={`mt-3 leading-relaxed opacity-80 ${i === 0 ? "max-w-md text-base lg:text-lg" : "text-sm"}`}>{prog.text}</p>
              </div>
              <div className="absolute -bottom-10 -right-10 h-40 w-40 rounded-full bg-white/15 transition-transform duration-700 group-hover:scale-150" />
            </motion.div>
          ))}
        </div>

        <div className="mt-16 grid grid-cols-1 gap-8 md:grid-cols-3">
          {BENEFITS.map((b, i) => (
            <motion.div
              key={b.title}
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.7, delay: i * 0.1 }}
              className="flex gap-4"
            >
              <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-[#16361f] text-[#b8d99c] shadow-lg shadow-[#16361f]/20">
                <b.icon className="h-6 w-6" />
              </div>
              <div>
                <h4 className="text-lg font-bold text-[#16361f]">{b.title}</h4>
                <p className="mt-2 text-sm leading-relaxed text-[#16361f]/65">{b.text}</p>
              </div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* ================= CTA ================= */}
      <section className="px-5 pb-8 sm:px-8">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, rotateX: 20 }}
          whileInView={{ opacity: 1, scale: 1, rotateX: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
          className="relative mx-auto max-w-7xl overflow-hidden rounded-[40px] bg-gradient-to-br from-[#b8d99c] via-[#d9ecc6] to-[#b9d3e8] px-8 py-16 text-center sm:py-20"
          style={{ transformPerspective: 1200 }}
        >
          <div className="bm-orb left-[-5%] top-[-30%] h-72 w-72 bg-white/60" />
          <div className="bm-orb bottom-[-40%] right-[-5%] h-80 w-80 bg-[#f3c1cc]/70" />
          <h2 className="relative mx-auto max-w-3xl text-4xl font-bold leading-tight text-[#16361f] sm:text-6xl">
            Một chai mỗi ngày, <span className="font-serif-display italic">khỏe</span> từ bên trong.
          </h2>
          <div className="relative mt-10 flex flex-wrap justify-center gap-3">
            <Link to="/products" className="group inline-flex items-center gap-2 rounded-full bg-[#16361f] px-8 py-4 font-medium text-white shadow-xl transition-all hover:-translate-y-0.5">
              Đặt ngay <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
            <Link to="/contact" className="inline-flex items-center rounded-full bg-white/70 px-8 py-4 font-medium text-[#16361f] transition-all hover:-translate-y-0.5 hover:bg-white">
              Liên hệ tư vấn
            </Link>
          </div>
        </motion.div>
      </section>

      {quickViewProduct && (
        <CartProduct product={quickViewProduct} onClose={() => setQuickViewProduct(null)} onAddToCart={() => notifyAdded()} />
      )}
    </div>
  );
}
