import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionValue, motion, useAnimationFrame, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { Product } from "../../types/Product";
import { hasImage, optimizeImage } from "./imageUtils";
import { PhotoLayers, getPhotoLayers, photoWidth } from "./photoLayers";

const PERSPECTIVE = 1400;
// The layers are flat cut-outs of a real photo, so the depth illusion only holds for modest angles
const MAX_TILT = 24;
const DRAG_TILT = 22;

type Shown =
  | { kind: "photo"; key: string; layers: PhotoLayers }
  | { kind: "plain"; key: string; url: string }
  | { kind: "placeholder"; key: string; liquid: string };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
// Lifting a layer towards the viewer also enlarges it; shrinking by the same factor keeps it exactly where it sits in the photo
const lift = (z: number) => ({ z, scale: (PERSPECTIVE - z) / PERSPECTIVE });

function PhotoStack({ layers, tiltY, reduceMotion }: { layers: PhotoLayers; tiltY: MotionValue<number>; reduceMotion: boolean }) {
  const glareX = useTransform(tiltY, [-MAX_TILT, MAX_TILT], ["90%", "10%"]);
  const cut = (clip?: string) => (
    <img
      src={layers.src}
      alt=""
      draggable={false}
      className="pointer-events-none absolute inset-0 h-full w-full"
      style={clip ? { clipPath: clip, WebkitClipPath: clip } : undefined}
    />
  );

  if (!layers.layered) return <div className="absolute inset-0">{cut()}</div>;

  const seam = pct(layers.seam);
  const top = pct(layers.bottleTop);
  const firstBand = layers.bands.length ? pct(layers.bands[0][0]) : "100%";
  // Back layer = everything that isn't the bottle or a floating ingredient row: the title and anything touching it
  const backClip = `polygon(0 0, 100% 0, 100% ${firstBand}, ${seam} ${firstBand}, ${seam} ${top}, 0 ${top})`;
  const bottleClip = `inset(${top} ${pct(1 - layers.seam)} 0 0)`;

  return (
    <>
      <div className="absolute inset-0">{cut(backClip)}</div>
      {layers.bands.map(([bandTop, bandBottom], i) => (
        <motion.div
          key={i}
          className="absolute inset-0"
          style={lift(16 + (i % 2) * 10)}
          animate={reduceMotion ? undefined : { y: [0, -4, 0] }}
          transition={{ duration: 3.6 + i * 0.4, repeat: Infinity, ease: "easeInOut", delay: i * 0.35 }}
        >
          {cut(`inset(${pct(bandTop)} 0 ${pct(1 - bandBottom)} ${seam})`)}
        </motion.div>
      ))}
      <motion.div
        className="absolute inset-0"
        style={lift(48)}
        animate={reduceMotion ? undefined : { y: [0, -6, 0] }}
        transition={{ duration: 4.4, repeat: Infinity, ease: "easeInOut" }}
      >
        {cut(bottleClip)}
        {/* A highlight that slides across the glass as the bottle turns, masked to the bottle's own pixels */}
        <motion.div
          className="pointer-events-none absolute inset-0"
          style={{
            clipPath: bottleClip,
            WebkitClipPath: bottleClip,
            WebkitMaskImage: `url(${layers.src})`,
            maskImage: `url(${layers.src})`,
            WebkitMaskSize: "100% 100%",
            maskSize: "100% 100%",
            backgroundImage: "linear-gradient(105deg, transparent 40%, rgba(255,255,255,0.55) 50%, transparent 60%)",
            backgroundSize: "300% 100%",
            backgroundPositionX: glareX,
            opacity: 0.7,
          }}
        />
      </motion.div>
    </>
  );
}

// For products that don't have a photo yet
function BottlePlaceholder({ liquid }: { liquid: string }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
      <svg viewBox="0 0 120 262" className="h-[62%] drop-shadow-[0_30px_30px_rgba(22,54,31,0.18)]" aria-hidden>
        <rect x="35" y="2" width="50" height="28" rx="6" fill="#cfd4d9" />
        <path d="M40 30h40v12q20 10 22 36v164q0 18-18 18H36q-18 0-18-18V78q2-26 22-36z" fill={liquid} stroke="rgba(255,255,255,0.8)" strokeWidth="2" />
        <path d="M26 118a34 34 0 0 1 68 0v92a34 22 0 0 1-68 0z" fill="#efe9d3" />
        <path d="M26 170h68v40a34 22 0 0 1-68 0z" fill="#2f6a3a" />
        <text x="60" y="150" textAnchor="middle" fontSize="12" fontWeight="700" fill="#2e6135" fontFamily="Poppins, sans-serif">
          BẾP MẦM
        </text>
      </svg>
      <p className="text-sm text-[#16361f]/50">Ảnh sản phẩm đang cập nhật</p>
    </div>
  );
}

interface Props {
  product: Product | null;
  /** drink colour for the placeholder bottle */
  liquid?: string;
  className?: string;
}

/**
 * The real product photo, cut out and split into depth layers (title → ingredients → bottle),
 * turning gently within a limited angle.
 */
export default function ProductPhoto3D({ product, liquid = "#e6dcc4", className }: Props) {
  const reduceMotion = !!useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  const [shown, setShown] = useState<Shown | null>(null);
  const tiltY = useMotionValue(0);
  const tiltX = useMotionValue(0);
  const pointer = useRef({ x: 0, y: 0 });
  const drag = useRef<{ startX: number; from: number } | null>(null);
  const dragTilt = useRef(0);
  const visible = useRef(true);

  const productId = product?.id;
  const image = product?.hinh_anh;

  useEffect(() => {
    if (productId === undefined) return;
    const key = String(productId);
    if (!hasImage(image)) {
      setShown({ kind: "placeholder", key, liquid });
      return;
    }
    let cancelled = false;
    const url = optimizeImage(image, photoWidth());
    // The previous product stays on stage until this photo is cut out, so the swap is one clean transition
    getPhotoLayers(url)
      .then((layers) => {
        if (!cancelled) setShown({ kind: "photo", key, layers });
      })
      .catch(() => {
        if (!cancelled) setShown({ kind: "plain", key, url });
      });
    return () => {
      cancelled = true;
    };
  }, [productId, image, liquid]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setSize(Math.min(el.clientWidth, el.clientHeight));
    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(el);
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      visible.current = entry.isIntersecting;
    });
    intersectionObserver.observe(el);
    return () => {
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
    };
  }, []);

  useAnimationFrame((time, delta) => {
    if (!visible.current) return;
    const t = time / 1000;
    // Let go of a drag and the photo eases back to facing the viewer
    if (!drag.current) dragTilt.current *= Math.exp(-delta / 280);
    const swayY = reduceMotion ? 0 : Math.sin(t * 0.8) * 7;
    const swayX = reduceMotion ? 0 : Math.sin(t * 0.55) * 2;
    const targetY = clamp(swayY + pointer.current.x * 12 + dragTilt.current, -MAX_TILT, MAX_TILT);
    const targetX = clamp(swayX - pointer.current.y * 6, -10, 10);
    const k = 1 - Math.exp(-delta / 140);
    tiltY.set(tiltY.get() + (targetY - tiltY.get()) * k);
    tiltX.set(tiltX.get() + (targetX - tiltX.get()) * k);
  });

  const endDrag = () => {
    drag.current = null;
  };

  return (
    <div
      ref={stageRef}
      role="img"
      aria-label={product?.ten_san_pham}
      className={`cursor-grab select-none active:cursor-grabbing ${className ?? ""}`}
      style={{ perspective: PERSPECTIVE, touchAction: "pan-y" }}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (e.pointerType === "mouse") {
          pointer.current = { x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: ((e.clientY - rect.top) / rect.height) * 2 - 1 };
        }
        if (drag.current) {
          dragTilt.current = clamp(drag.current.from + (e.clientX - drag.current.startX) * 0.12, -DRAG_TILT, DRAG_TILT);
        }
      }}
      onPointerDown={(e) => {
        drag.current = { startX: e.clientX, from: dragTilt.current };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={() => {
        pointer.current = { x: 0, y: 0 };
      }}
    >
      {!shown && product && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#2f6b3a] border-t-transparent" />
        </div>
      )}
      <AnimatePresence initial={false}>
        {shown && size > 0 && (
          <motion.div
            key={shown.key}
            className="absolute left-1/2 top-1/2"
            style={{ width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, transformStyle: "preserve-3d" }}
            initial={{ opacity: 0, rotateY: 18, scale: 0.96 }}
            animate={{ opacity: 1, rotateY: 0, scale: 1 }}
            exit={{ opacity: 0, rotateY: -18, scale: 0.96 }}
            transition={{ duration: 0.55, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <motion.div className="absolute inset-0" style={{ rotateY: tiltY, rotateX: tiltX, transformStyle: "preserve-3d" }}>
              {shown.kind === "photo" && <PhotoStack layers={shown.layers} tiltY={tiltY} reduceMotion={reduceMotion} />}
              {shown.kind === "plain" && (
                <img src={shown.url} alt="" draggable={false} className="absolute inset-0 h-full w-full rounded-[32px] object-contain" />
              )}
              {shown.kind === "placeholder" && <BottlePlaceholder liquid={shown.liquid} />}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
