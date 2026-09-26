import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Layout, Button, Avatar, Dropdown, message, Select } from "antd";
import {
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  UserOutlined,
  LogoutOutlined,
  ShopOutlined, // Tao import thêm cái icon Cửa hàng ở đây
  ClusterOutlined,
} from "@ant-design/icons";
import { useAuth, ALL_BRANCHES } from "../contexts/AuthContext";
import useIsMobile from "../hooks/useIsMobile";
import { branchAPI, Branch } from "../api/branchAPI";
// theme removed

const { Header: AntHeader } = Layout;

export default function Header() {
  const navigate = useNavigate();
  const { setToken, sidebarCollapsed, setSidebarCollapsed, mobileSidebarOpen, setMobileSidebarOpen, selectedBranch, setSelectedBranch } = useAuth();
  const isMobile = useIsMobile();
  const sidebarIsOpen = isMobile ? mobileSidebarOpen : !sidebarCollapsed;
  const toggleSidebar = () => {
    if (isMobile) setMobileSidebarOpen(!mobileSidebarOpen);
    else setSidebarCollapsed(!sidebarCollapsed);
  };

  // Lấy data user từ két sắt
  const userRaw = localStorage.getItem("user");
  const user = userRaw ? JSON.parse(userRaw) : null;

  // Branch switcher - only the shop owner/admin isn't pinned to one branch, so only they
  // get to pick which branch's data they're viewing. Staff accounts are locked server-side
  // to their own branch_id regardless of what (if anything) is stored here.
  const [branches, setBranches] = useState<Branch[]>([]);

  useEffect(() => {
    if (user?.role !== 'admin') return;
    branchAPI.getAll().then(setBranches).catch(() => {});
  }, [user?.role]);

  // Chỉ cập nhật state dùng chung; AuthContext tăng branchVersion và các trang
  // tự tải lại dữ liệu của mình. Trước đây chỗ này gọi window.location.reload(),
  // nghĩa là mỗi lần đổi chi nhánh người dùng phải ngồi nhìn màn hình trắng chờ
  // toàn bộ ứng dụng khởi động lại (và chờ máy chủ thức dậy).
  const handleBranchChange = (value: string) => {
    setSelectedBranch(value);
  };

  const handleLogout = () => {
    setToken(null);
    navigate("/auth");
  };

  // Hàm xử lý khi bấm nút "Xem cửa hàng"
  // Mỗi tài khoản admin ứng với một cửa hàng riêng, nên phải gài api_key của
  // đúng shop đó vào link thì shop-frontend mới hiển thị đúng dữ liệu của shop này
  // (thay vì luôn hiển thị chung một shop mặc định như trước).
  const handleViewShop = () => {
    const apiKey = user?.api_key || localStorage.getItem('api_key');
    if (user && user.shop_id && apiKey) {
      window.open(`https://bepmam-shop.vercel.app/?api_key=${apiKey}`, '_blank');
    } else {
      message.error('Không tìm thấy API key của cửa hàng. Vui lòng đăng nhập lại.');
    }
  };

  const userMenuItems = [
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: 'Đăng xuất',
      onClick: handleLogout,
    },
  ];

  return (
    <AntHeader style={{ background: '#fff', padding: isMobile ? '0 8px' : '0 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
        <Button
          type="text"
          icon={sidebarIsOpen ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
          onClick={toggleSidebar}
          style={{ fontSize: '16px', width: isMobile ? 44 : 64, height: 64, flexShrink: 0 }}
        />
        <h1 style={{
          margin: 0,
          fontSize: isMobile ? 15 : 24,
          fontWeight: 'bold',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}>
          {isMobile ? 'Quản lý cửa hàng' : 'Hệ thống quản lý cửa hàng'}
        </h1>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 16, flexShrink: 0 }}>
        {user?.role === 'admin' && (
          <Select
            value={selectedBranch}
            onChange={handleBranchChange}
            suffixIcon={<ClusterOutlined />}
            style={{ width: isMobile ? 120 : 200 }}
            popupMatchSelectWidth={false}
          >
            <Select.Option value={ALL_BRANCHES}>Tất cả chi nhánh</Select.Option>
            {branches.map((b) => (
              <Select.Option key={b.id} value={String(b.id)}>{b.name}</Select.Option>
            ))}
          </Select>
        )}

        {/* Nút Xem Cửa Hàng tao nhét vào đây, đứng cạnh nút đổi Theme */}
        <Button
          type="primary"
          icon={<ShopOutlined />}
          onClick={handleViewShop}
          style={{ display: 'flex', alignItems: 'center', background: '#16a34a' }}
        >
          {!isMobile && 'Xem cửa hàng'}
        </Button>

        {/* theme toggle removed */}

        {user && (
          <Dropdown menu={{ items: userMenuItems }} placement="bottomRight">
            <div style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
              <Avatar icon={<UserOutlined />} />
              {!isMobile && <span style={{ marginLeft: '8px' }}>{user.ho_ten || user.ten_dang_nhap}</span>}
            </div>
          </Dropdown>
        )}
      </div>
    </AntHeader>
  );
}