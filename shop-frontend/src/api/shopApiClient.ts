import axios from "axios";

// API key mặc định lấy từ .env (dùng khi mở web trực tiếp, không qua admin)
// REACT_APP_SHOP_API_KEY=your_api_key_here
const DEFAULT_API_KEY = process.env.REACT_APP_SHOP_API_KEY || "144e4f93b8392d04468122f83c2839ada2ab2ea6996e159c227282b6cb5a5b97";
const API_BASE_URL = process.env.REACT_APP_SHOP_API_URL || "https://bepmam-backend.onrender.com/api";

// Mỗi admin có một cửa hàng riêng: khi admin-frontend mở web này kèm ?api_key=...,
// ưu tiên dùng key đó (và ghi nhớ lại) thay vì key mặc định, để mỗi tài khoản admin
// xem đúng dữ liệu cửa hàng của mình thay vì luôn thấy chung một shop.
const resolveApiKey = (): string => {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlKey = params.get("api_key");
    if (urlKey) {
      localStorage.setItem("shop_api_key", urlKey);
      params.delete("api_key");
      const newSearch = params.toString();
      window.history.replaceState({}, "", window.location.pathname + (newSearch ? `?${newSearch}` : "") + window.location.hash);
      return urlKey;
    }
    return localStorage.getItem("shop_api_key") || DEFAULT_API_KEY;
  } catch {
    return DEFAULT_API_KEY;
  }
};

export const API_KEY = resolveApiKey();

const defaultHeaders: Record<string, string> = {
  "Content-Type": "application/json",
};
if (API_KEY) {
  defaultHeaders["x-api-key"] = API_KEY;
}

/**
 * API client for shop-frontend
 * Uses x-api-key header for authentication when configured
 */
const shopApiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: defaultHeaders,
});

shopApiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      if (config.headers) {
        (config.headers as any)['Authorization'] = `Bearer ${token}`;
      } else {
        config.headers = { Authorization: `Bearer ${token}` } as any;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Handle response errors
shopApiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      console.error("Invalid API key or token - please check your credentials");
    }
    return Promise.reject(error);
  }
);

export default shopApiClient;