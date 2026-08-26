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
import { useAuth } from "../contexts/AuthContext";
import useIsMobile from "../hooks/useIsMobile";
import { branchAPI, Branch } from "../api/branchAPI";
// theme removed

const { Header: AntHeader } = Layout;
const ALL_BRANCHES_VALUE = "all";

export default function Header() {
  const navigate = useNavigate();
  const { setToken, sidebarCollapsed, setSidebarCollapsed, mobileSidebarOpen, setMobileSidebarOpen } = useAuth();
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
  const [selectedBranch, setSelectedBranch] = useState<string>(
    () => localStorage.getItem("selected_branch_id") || ALL_BRANCHES_VALUE
  );

  useEffect(() => {
    if (user?.role !== 'admin') return;
    branchAPI.getAll().then(setBranches).catch(() => {});
  }, [user?.role]);

  const handleBranchChange = (value: string) => {
    setSelectedBranch(value);
    if (value === ALL_BRANCHES_VALUE) {
      localStorage.removeItem("selected_branch_id");
    } else {
      localStorage.setItem("selected_branch_id", value);
    }
    // Simplest way to make every page re-fetch under the new branch scope, rather than
    // threading a "current branch" refresh signal through every page in the app.
    window.location.reload();
  };

  const handleLogout = () => {
    setToken(null);
    navigate("/auth");
  };

  // Hàm xử lý khi bấm nút "Xem cửa hàng"
  const handleViewShop = () => {
    if (user && user.shop_id) {
      // Mở sang web khách hàng đã deploy, tự động gài ID vào link
      window.open(`https://bepmam-shop.vercel.app/?shop_id=${user.shop_id}`, '_blank');
    } else {
      message.error('Tài khoản này chưa được liên kết với cửa hàng nào!');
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
            <Select.Option value={ALL_BRANCHES_VALUE}>Tất cả chi nhánh</Select.Option>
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