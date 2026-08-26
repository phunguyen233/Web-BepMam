import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import { Layout, ConfigProvider } from "antd";
import Sidebar from "./components/Sidebar";
import Header from "./components/Header";
import RequireAuth from "./components/RequireAuth";
import useIsMobile from "./hooks/useIsMobile";
import Dashboard from "./pages/Dashboard";
import Products from "./pages/Products";
import Categories from "./pages/Categories";
import Customers from "./pages/Customers";
import Orders from "./pages/Orders";
import Promotions from "./pages/Promotions";
import Inventory from "./pages/Inventory";
import InventoryExports from "./pages/InventoryExports";
import Ingredients from "./pages/Ingredients";
import Recipes from "./pages/Recipes";
import ApiKey from "./pages/ApiKey";
import Staffs from "./pages/Staffs";
import Branches from "./pages/Branches";
import Reports from "./pages/Reports";
import Auth from "./pages/Auth";
import { AuthProvider, useAuth } from "./contexts/AuthContext";

const { Content, Sider } = Layout;

function InnerApp() {
  const { token, sidebarCollapsed, mobileSidebarOpen, setMobileSidebarOpen } = useAuth();
  const isMobile = useIsMobile();
  const currentUser = React.useMemo(() => {
    try {
      const raw = localStorage.getItem('user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, []);

  const isStaff = currentUser?.role === 'staff';

  // Crossing back to desktop should always leave the mobile drawer closed, so it
  // doesn't reappear open next time the viewport shrinks below the breakpoint.
  useEffect(() => {
    if (!isMobile) setMobileSidebarOpen(false);
  }, [isMobile, setMobileSidebarOpen]);

  // On mobile the sidebar is an overlay drawer (hidden unless explicitly opened) instead of
  // the desktop's permanently-reserved column, so it never pushes page content around.
  const siderCollapsed = isMobile ? !mobileSidebarOpen : sidebarCollapsed;

  return (
    <Router>
      {token ? (
        <Layout style={{ minHeight: '100vh' }}>
          {isMobile && mobileSidebarOpen && (
            <div
              onClick={() => setMobileSidebarOpen(false)}
              style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 9 }}
            />
          )}
          <Sider
            width={280}
            collapsedWidth={0}
            collapsed={siderCollapsed}
            style={{
              background: '#fff',
              position: 'fixed',
              left: 0,
              top: 0,
              bottom: 0,
              height: '100vh',
              overflow: 'auto',
              zIndex: 10,
            }}
          >
            <Sidebar />
          </Sider>
          <Layout style={{ marginLeft: isMobile ? 0 : (sidebarCollapsed ? 0 : 280) }}>
            <Header />
            <Content style={{
              margin: isMobile ? '12px 8px' : '24px 16px',
              padding: isMobile ? 12 : 24,
              background: '#fff',
              minHeight: '100vh',
              overflowX: 'hidden',
            }}>
              <Routes>
                <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
                <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
                <Route path="/products" element={<RequireAuth><Products /></RequireAuth>} />
                <Route path="/categories" element={<RequireAuth><Categories /></RequireAuth>} />
                <Route path="/customers" element={<RequireAuth><Customers /></RequireAuth>} />
                <Route path="/ingredients" element={<RequireAuth><Ingredients /></RequireAuth>} />
                <Route path="/recipes" element={<RequireAuth><Recipes /></RequireAuth>} />
                <Route path="/orders" element={<RequireAuth><Orders /></RequireAuth>} />
                <Route path="/promotions" element={<RequireAuth><Promotions /></RequireAuth>} />
                <Route path="/inventory" element={<RequireAuth><Inventory /></RequireAuth>} />
                <Route path="/inventory-exports" element={<RequireAuth><InventoryExports /></RequireAuth>} />
                <Route path="/staffs" element={isStaff ? <Navigate to="/dashboard" replace /> : <RequireAuth><Staffs /></RequireAuth>} />
                <Route path="/branches" element={isStaff ? <Navigate to="/dashboard" replace /> : <RequireAuth><Branches /></RequireAuth>} />
                <Route path="/reports" element={isStaff ? <Navigate to="/dashboard" replace /> : <RequireAuth><Reports /></RequireAuth>} />
                <Route path="/api-key" element={isStaff ? <Navigate to="/dashboard" replace /> : <RequireAuth><ApiKey /></RequireAuth>} />
                <Route path="*" element={<RequireAuth><Dashboard /></RequireAuth>} />
              </Routes>
            </Content>
          </Layout>
        </Layout>
      ) : (
        <div>
          <Routes>
            <Route path="/login" element={<Auth />} />
            <Route path="/register" element={<Auth />} />
            {/* If not authenticated, redirect everything else to login */}
            <Route path="*" element={<Auth />} />
          </Routes>
        </div>
      )}
    </Router>
  );
}

function App() {
  return (
    <AuthProvider>
      <ConfigProvider
        theme={{
          token: {
            colorPrimary: '#16a34a',
          },
        }}
      >
        <InnerApp />
      </ConfigProvider>
    </AuthProvider>
  );
}

export default App;
