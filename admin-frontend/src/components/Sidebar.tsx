import { Link, useLocation } from "react-router-dom";
import { Menu, type MenuProps } from "antd";
import { HomeOutlined, LineChartOutlined, ReadOutlined, HistoryOutlined, SafetyCertificateOutlined, ShoppingOutlined, AppstoreOutlined, UserOutlined, ShoppingCartOutlined, InboxOutlined, ExportOutlined, BookOutlined, StarOutlined, KeyOutlined, ShopOutlined, FileExcelOutlined, TagsOutlined, ClusterOutlined } from "@ant-design/icons";
import { useAuth } from "../contexts/AuthContext";
import useCurrentUser from "../hooks/useCurrentUser";
import useIsMobile from "../hooks/useIsMobile";

export default function Sidebar() {
  const location = useLocation();
  const { sidebarCollapsed, setMobileSidebarOpen } = useAuth();
  const isMobile = useIsMobile();
  // On mobile the drawer is either fully open (280px, full labels) or fully hidden (0px) -
  // there's no icon-only rail state, so ignore the persisted desktop collapse preference here.
  const effectiveCollapsed = isMobile ? false : sidebarCollapsed;

  const { isStaff } = useCurrentUser();

  const menuItems: MenuProps['items'] = [
    {
      key: "/dashboard",
      icon: <HomeOutlined />,
      label: <Link to="/dashboard">Trang chủ</Link>,
    },
    // Doanh thu ngày chỉ dành cho chủ quán - nhân viên không xem doanh thu.
    ...(!isStaff ? [{
      key: "/daily-revenue",
      icon: <LineChartOutlined />,
      label: <Link to="/daily-revenue">Doanh thu ngày</Link>,
    }] : []),
    {
      key: "/products",
      icon: <ShoppingOutlined />,
      label: <Link to="/products">Sản phẩm</Link>,
    },
    {
      key: "/categories",
      icon: <AppstoreOutlined />,
      label: <Link to="/categories">Danh mục</Link>,
    },
    {
      key: "/ingredients",
      icon: <StarOutlined />,
      label: <Link to="/ingredients">Nguyên liệu</Link>,
    },
    {
      key: "/recipes",
      icon: <BookOutlined />,
      label: <Link to="/recipes">Công thức</Link>,
    },
    {
      key: "/customers",
      icon: <UserOutlined />,
      label: <Link to="/customers">Khách hàng</Link>,
    },
    {
      key: "/orders",
      icon: <ShoppingCartOutlined />,
      label: <Link to="/orders">Đơn hàng</Link>,
    },
    {
      key: "/inventory",
      icon: <InboxOutlined />,
      label: <Link to="/inventory">Nhập kho</Link>,
    },
    {
      key: "/inventory-exports",
      icon: <ExportOutlined />,
      label: <Link to="/inventory-exports">Xuất kho</Link>,
    },
    {
      key: "/promotions",
      icon: <TagsOutlined />,
      label: <Link to="/promotions">Khuyến mại</Link>,
    },
    ...(!isStaff ? [
      {
        key: "/branches",
        icon: <ClusterOutlined />,
        label: <Link to="/branches">Chi nhánh</Link>,
      },
      {
        key: "/staffs",
        icon: <UserOutlined />,
        label: <Link to="/staffs">Nhân viên</Link>,
      },
      {
        key: "/reports",
        icon: <FileExcelOutlined />,
        label: <Link to="/reports">Báo cáo</Link>,
      },
      {
        key: "/data-health",
        icon: <SafetyCertificateOutlined />,
        label: <Link to="/data-health">Kiểm tra số liệu</Link>,
      },
      {
        key: "/activity-logs",
        icon: <HistoryOutlined />,
        label: <Link to="/activity-logs">Nhật ký thao tác</Link>,
      },
      {
        key: "/api-key",
        icon: <KeyOutlined />,
        label: <Link to="/api-key">API Key</Link>,
      },
    ] : []),
    {
      type: 'divider',
    },
    {
      key: "/guide",
      icon: <ReadOutlined />,
      label: <Link to="/guide">Hướng dẫn nhanh</Link>,
    },
  ];

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '12px', overflow: 'hidden' }}>
        <div style={{
          minWidth: 40, width: 40, height: 40, borderRadius: '50%', backgroundColor: '#dcfce7',
          display: 'flex', justifyContent: 'center', alignItems: 'center', color: '#16a34a', fontSize: '20px'
        }}>
          <ShopOutlined />
        </div>
        {!effectiveCollapsed && (
          <div style={{ display: 'flex', flexDirection: 'column', whiteSpace: 'nowrap' }}>
            <span style={{ fontWeight: 'bold', fontSize: '18px', color: '#16a34a', lineHeight: 1.2 }}>Admin</span>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>Quản trị cửa hàng</span>
          </div>
        )}
      </div>
      <Menu
        mode="inline"
        selectedKeys={[location.pathname]}
        style={{ flex: 1, borderRight: 0 }}
        inlineCollapsed={effectiveCollapsed}
        items={menuItems}
        onClick={() => { if (isMobile) setMobileSidebarOpen(false); }}
      />
    </div>
  );
}
