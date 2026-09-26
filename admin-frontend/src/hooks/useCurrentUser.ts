import { useMemo } from 'react';

// Thông tin tài khoản đang đăng nhập, đọc từ localStorage.
//
// Trước đây mỗi trang tự viết lại đoạn try/catch/JSON.parse này (Dashboard,
// DailyRevenue, Sidebar, App, Products...), mỗi nơi một kiểu và dễ sót khi thêm
// vai trò mới. Gom về một chỗ để câu hỏi "tài khoản này được làm gì" chỉ có đúng
// một câu trả lời trong toàn hệ thống.
//
// LƯU Ý QUAN TRỌNG: đây chỉ là dữ liệu để VẼ GIAO DIỆN cho gọn. Không được coi
// nó là hàng rào bảo mật - localStorage người dùng sửa được. Quyền thật do
// backend quyết định (xem middleware/authMiddleware.js và utils/redactForRole.js).

export interface CurrentUser {
  id?: number;
  name?: string;
  email?: string;
  role?: string;
  shop_id?: number;
  branch_id?: number | null;
  api_key?: string;
  ho_ten?: string;
  ten_dang_nhap?: string;
}

export interface CurrentUserInfo {
  user: CurrentUser | null;
  role: string;
  /** Nhân viên: vận hành quán được, nhưng không xem doanh thu/lợi nhuận. */
  isStaff: boolean;
  /** Chủ cửa hàng (hoặc superadmin): toàn quyền. */
  isOwner: boolean;
  /** Tên hiển thị trên thanh tiêu đề. */
  displayName: string;
}

export const readCurrentUser = (): CurrentUser | null => {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export default function useCurrentUser(): CurrentUserInfo {
  return useMemo(() => {
    const user = readCurrentUser();
    const role = user?.role || '';
    return {
      user,
      role,
      isStaff: role === 'staff',
      isOwner: role === 'admin' || role === 'superadmin',
      displayName: user?.ho_ten || user?.name || user?.ten_dang_nhap || user?.email || 'Tài khoản',
    };
  }, []);
}
