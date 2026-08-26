import axios from "axios";

// Ưu tiên dùng biến môi trường, nếu không có thì fallback sang URL deploy
const API_BASE_URL =
  process.env.REACT_APP_API_URL || "https://bepmam-backend.onrender.com/api";

const axiosClient = axios.create({
  baseURL: API_BASE_URL,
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

// Handle lỗi response
axiosClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Token hết hạn hoặc sai
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      window.location.href = "/auth";
    }
    return Promise.reject(error);
  }
);

export default axiosClient;