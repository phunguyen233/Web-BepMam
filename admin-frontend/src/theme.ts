// Bảng màu và các hằng số giao diện dùng chung cho toàn bộ trang quản trị.
//
// Trước đây mỗi trang tự khai báo một object THEME riêng (Dashboard, Recipes...)
// cộng với hàng trăm mã màu viết thẳng trong style inline, nên đổi màu thương
// hiệu là phải sửa tay hàng chục file và chắc chắn sót. Mọi màu mới phải được
// thêm vào đây thay vì gõ trực tiếp trong component.

export const THEME = {
  // Màu thương hiệu
  primaryGreen: '#16a34a',
  primaryGreenDark: '#15803d',
  lightGreenBg: '#f0fdf4',

  // Chữ
  textDark: '#1e293b',
  textStrong: '#0f172a',
  textSecondary: '#64748b',
  textMuted: '#94a3b8',

  // Nền và đường kẻ
  bgPage: '#f8fafc',
  bgCard: '#ffffff',
  bgSubtle: '#fafafa',
  borderLight: '#f1f5f9',
  border: '#e2e8f0',

  // Màu trạng thái - dùng thống nhất cho tag, thẻ số liệu, cảnh báo
  success: '#16a34a',
  successBg: '#f0fdf4',
  warning: '#f97316',
  warningBg: '#fff7ed',
  danger: '#ef4444',
  dangerBg: '#fef2f2',
  info: '#2563eb',
  infoBg: '#eff6ff',
  purple: '#9333ea',
  purpleBg: '#faf5ff',

  // Đổ bóng
  shadowSubtle: '0 4px 18px 0 rgba(0, 0, 0, 0.03)',
  shadowCard: '0 4px 6px -1px rgba(0,0,0,0.02), 0 2px 4px -2px rgba(0,0,0,0.02)',
  shadowRaised: '0 4px 20px rgba(0,0,0,0.06)',

  // Bo góc
  radiusCard: 16,
  radiusPanel: 12,
  radiusControl: 10,
} as const;

// Ngưỡng chuyển sang bố cục điện thoại, khớp với useIsMobile.
export const MOBILE_BREAKPOINT = 768;

// Định dạng tiền Việt. Dùng hàm chung để không còn cảnh chỗ thì "1,000,000 đ",
// chỗ thì "1.000.000₫", chỗ lại quên mất đơn vị.
export const formatVND = (value: number | string | null | undefined): string => {
  const num = Number(value ?? 0);
  if (!isFinite(num)) return '0 ₫';
  return `${Math.round(num).toLocaleString('vi-VN')} ₫`;
};

// Rút gọn cho nhãn biểu đồ: 1.250.000 -> "1,25tr", 45.000 -> "45k".
export const formatCompactVND = (value: number | string | null | undefined): string => {
  const num = Number(value ?? 0);
  if (!isFinite(num) || num === 0) return '0';
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `${(num / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1).replace('.', ',')}tr`;
  if (abs >= 1_000) return `${Math.round(num / 1_000)}k`;
  return String(Math.round(num));
};

// Phần trăm thay đổi giữa hai kỳ. Trả về null khi kỳ trước bằng 0, vì "tăng vô
// hạn phần trăm" không nói lên điều gì - chỗ hiển thị sẽ ghi "kỳ trước chưa có
// số liệu" thay vì một con số vô nghĩa.
export const percentChange = (current: number, previous: number): number | null => {
  if (!previous || previous === 0) return null;
  return ((current - previous) / previous) * 100;
};

export default THEME;
