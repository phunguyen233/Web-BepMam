import axios, { AxiosError } from "axios";

// Ưu tiên dùng biến môi trường, nếu không có thì fallback sang URL deploy
const API_BASE_URL =
  process.env.REACT_APP_API_URL || "https://bepmam-backend.onrender.com/api";

// Máy chủ nằm trên gói miễn phí nên tự ngủ khi không ai dùng, và lần gọi đầu
// tiên sau đó mất 30-60 giây để đánh thức. Không đặt timeout thì trình duyệt treo
// vô thời hạn mà không báo gì; đặt quá ngắn (mặc định vài giây của nhiều thư
// viện) thì lần nào mở web buổi sáng cũng báo lỗi oan.
const REQUEST_TIMEOUT_MS = 60000;

const axiosClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: REQUEST_TIMEOUT_MS,
});

// Attach token + selected branch (from the Header's branch switcher) tự động.
// Backend ignores this header for staff/storefront roles - it only matters for admin,
// whose account isn't pinned to one branch and can switch between them.
axiosClient.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const branchId = localStorage.getItem("selected_branch_id");
  if (branchId && config.headers) {
    config.headers["X-Branch-Id"] = branchId;
  }
  return config;
});

// Phân loại lỗi thành thứ người dùng hiểu được và biết phải làm gì tiếp.
//
// Trước đây mọi thất bại đều rơi vào một câu chung chung ("Lỗi khi..."), tệ nhất
// là ở màn đăng nhập: máy chủ đang ngủ dậy cũng báo "Email hoặc mật khẩu bị sai",
// khiến người dùng gõ lại mật khẩu đúng nhiều lần rồi tưởng mất tài khoản.
export type ApiErrorKind = "timeout" | "offline" | "network" | "auth" | "forbidden" | "notfound" | "server" | "client";

export interface FriendlyError {
  kind: ApiErrorKind;
  /** Câu hiển thị thẳng cho người dùng, đã nói rõ nên làm gì tiếp. */
  message: string;
  /** Lỗi này có đáng để mời người dùng bấm "Thử lại" không. */
  retryable: boolean;
  status?: number;
}

export const describeApiError = (error: any, fallback = "Đã xảy ra lỗi, vui lòng thử lại."): FriendlyError => {
  const err = error as AxiosError<any>;

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      kind: "offline",
      message: "Thiết bị đang không có mạng. Kiểm tra Wi-Fi hoặc 4G rồi thử lại.",
      retryable: true,
    };
  }

  if (err?.code === "ECONNABORTED") {
    return {
      kind: "timeout",
      message: "Máy chủ phản hồi quá lâu. Nếu đây là lần đầu dùng trong ngày, máy chủ cần khoảng 30 giây để khởi động — hãy đợi một chút rồi thử lại.",
      retryable: true,
    };
  }

  if (!err?.response) {
    return {
      kind: "network",
      message: "Không kết nối được tới máy chủ. Có thể máy chủ đang khởi động hoặc mạng bị gián đoạn — vui lòng thử lại sau ít phút.",
      retryable: true,
    };
  }

  const status = err.response.status;
  const serverMessage = err.response.data?.error || err.response.data?.message;

  if (status === 401) {
    return {
      kind: "auth",
      message: serverMessage || "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
      retryable: false,
      status,
    };
  }
  if (status === 403) {
    return {
      kind: "forbidden",
      message: serverMessage || "Tài khoản của bạn không có quyền thực hiện thao tác này.",
      retryable: false,
      status,
    };
  }
  if (status === 404) {
    // Backend trả đúng câu này ở route bắt-tất-cả khi ĐƯỜNG DẪN không tồn tại
    // (xem server.js), khác hẳn với "không tìm thấy bản ghi". Gặp nó nghĩa là
    // máy chủ đang chạy phiên bản cũ hơn giao diện - tình huống rất dễ xảy ra vì
    // frontend và backend được deploy riêng. Nói thẳng ra để không ai mất thời
    // gian đi tìm lỗi ở chỗ khác.
    if (serverMessage === "Không tìm thấy tài nguyên") {
      return {
        kind: "notfound",
        message: "Máy chủ chưa có chức năng này — nhiều khả năng backend đang chạy phiên bản cũ hơn giao diện. Hãy cập nhật (deploy lại) máy chủ rồi thử lại.",
        retryable: true,
        status,
      };
    }
    return {
      kind: "notfound",
      message: serverMessage || "Không tìm thấy dữ liệu. Có thể mục này vừa bị xoá bởi người khác — hãy tải lại trang.",
      retryable: false,
      status,
    };
  }
  if (status >= 500) {
    return {
      kind: "server",
      message: serverMessage || "Máy chủ gặp sự cố. Vui lòng thử lại sau ít phút; nếu vẫn lỗi hãy báo cho quản trị viên.",
      retryable: true,
      status,
    };
  }

  return { kind: "client", message: serverMessage || fallback, retryable: false, status };
};

// Handle lỗi response
axiosClient.interceptors.response.use(
  (response) => response,
  (error) => {
    // CHỈ đăng xuất khi máy chủ thật sự trả về 401. Lỗi mạng / timeout không có
    // `response`, và nếu coi chúng như token hỏng thì người dùng bị đá ra màn
    // đăng nhập mỗi lần rớt sóng - rồi lại không đăng nhập nổi vì vẫn mất mạng.
    if (error.response?.status === 401) {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      // Trang đăng nhập nằm ở "/auth" theo RequireAuth; các đường dẫn khác đều
      // được Route "*" đưa về đây.
      if (window.location.pathname !== "/auth") {
        window.location.href = "/auth";
      }
    }
    return Promise.reject(error);
  }
);

export default axiosClient;

// Chuẩn hoá phản hồi của các endpoint có phân trang.
//
// Frontend (Vercel) và backend (Render) được deploy riêng, nên luôn có khoảng
// thời gian hai bên lệch phiên bản. Backend bản cũ chưa hiểu tham số `page` sẽ
// trả về một MẢNG thuần thay vì { data, total, ... } - đọc `result.data` lúc đó
// ra undefined và cả trang vỡ với thông báo vô nghĩa.
//
// Hàm này nhận cả hai dạng: mảng thì tự bọc lại thành một trang duy nhất. Giao
// diện hiển thị đúng dữ liệu, chỉ là chưa có phân trang thật cho tới khi backend
// được cập nhật - suy giảm êm thay vì sập.
export interface Paged<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

export const normalizePage = <T,>(payload: any, limit: number): Paged<T> => {
  if (Array.isArray(payload)) {
    return { data: payload, total: payload.length, page: 1, limit: payload.length || limit };
  }
  return {
    data: Array.isArray(payload?.data) ? payload.data : [],
    total: Number(payload?.total ?? 0),
    page: Number(payload?.page ?? 1),
    limit: Number(payload?.limit ?? limit),
  };
};
