import React, { createContext, useContext, useEffect, useState } from "react";

// Giá trị đại diện cho "Tất cả chi nhánh" (không giới hạn theo chi nhánh nào).
export const ALL_BRANCHES = "all";

type AuthContextType = {
  token: string | null;
  setToken: (t: string | null) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (c: boolean) => void;
  // Mobile drawer open/closed - deliberately NOT persisted like sidebarCollapsed, since it's
  // a transient overlay state that shouldn't leak into the desktop push-sidebar preference.
  mobileSidebarOpen: boolean;
  setMobileSidebarOpen: (o: boolean) => void;

  // Chi nhánh admin đang xem. Vẫn lưu xuống localStorage vì axiosClient đọc từ
  // đó để gắn header X-Branch-Id, nhưng giờ có thêm state trong React để các
  // trang biết mà tự tải lại dữ liệu.
  selectedBranch: string;
  setSelectedBranch: (branchId: string) => void;
  /** Tăng lên mỗi lần đổi chi nhánh - các trang đưa vào mảng phụ thuộc của
   *  useEffect để tự fetch lại, thay cho việc nạp lại toàn bộ trang. */
  branchVersion: number;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setTokenState] = useState<string | null>(() => {
    try {
      return localStorage.getItem("token");
    } catch {
      return null;
    }
  });

  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);

  const [selectedBranch, setSelectedBranchState] = useState<string>(() => {
    try {
      return localStorage.getItem("selected_branch_id") || ALL_BRANCHES;
    } catch {
      return ALL_BRANCHES;
    }
  });
  const [branchVersion, setBranchVersion] = useState<number>(0);

  // Đổi chi nhánh trước đây gọi window.location.reload(): với máy chủ cần thời
  // gian khởi động, mỗi lần đổi là một màn hình trắng 30-60 giây. Giờ chỉ cập
  // nhật state và tăng branchVersion để các trang tự tải lại dữ liệu của chúng.
  const setSelectedBranch = (branchId: string) => {
    try {
      if (branchId === ALL_BRANCHES) localStorage.removeItem("selected_branch_id");
      else localStorage.setItem("selected_branch_id", branchId);
    } catch {}
    setSelectedBranchState(branchId);
    setBranchVersion((v) => v + 1);
  };

  const setToken = (t: string | null) => {
    try {
      if (t) localStorage.setItem("token", t);
      else {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
      }
    } catch {}
    setTokenState(t);
  };

  const setSidebarCollapsed = (c: boolean) => {
    try {
      // persist sidebar state in localStorage so it survives refreshes
      localStorage.setItem("sidebar_collapsed", c ? "1" : "0");
    } catch {}
    setSidebarCollapsedState(c);
  };

  // Keep token state in sync if another tab changes localStorage
  useEffect(() => {
    const handler = (e: StorageEvent) => {
      if (e.key === "token") setTokenState(e.newValue);
      if (e.key === "sidebar_collapsed") setSidebarCollapsedState(e.newValue === "1");
      if (e.key === "selected_branch_id") {
        setSelectedBranchState(e.newValue || ALL_BRANCHES);
        setBranchVersion((v) => v + 1);
      }
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  }, []);

  // read persisted sidebar state on mount
  useEffect(() => {
    try {
      const v = localStorage.getItem("sidebar_collapsed");
      if (v !== null) setSidebarCollapsedState(v === "1");
    } catch {}
  }, []);

  return (
    <AuthContext.Provider value={{
      token, setToken,
      sidebarCollapsed, setSidebarCollapsed,
      mobileSidebarOpen, setMobileSidebarOpen,
      selectedBranch, setSelectedBranch, branchVersion,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};

export default AuthContext;
