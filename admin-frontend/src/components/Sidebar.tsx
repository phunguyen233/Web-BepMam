import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, Badge, Tooltip, type MenuProps } from "antd";
import {
  HomeOutlined,
  ShoppingCartOutlined,
  TeamOutlined,
  InboxOutlined,
  ExperimentOutlined,
  DownloadOutlined,
  UploadOutlined,
  CoffeeOutlined,
  AppstoreOutlined,
  BookOutlined,
  TagsOutlined,
  GiftOutlined,
  BarChartOutlined,
  LineChartOutlined,
  CarOutlined,
  FileExcelOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  ClusterOutlined,
  IdcardOutlined,
  HistoryOutlined,
  KeyOutlined,
  ReadOutlined,
  ShopOutlined,
} from "@ant-design/icons";
import { useAuth } from "../contexts/AuthContext";
import useCurrentUser from "../hooks/useCurrentUser";
import useIsMobile from "../hooks/useIsMobile";
import { reportAPI } from "../api/reportAPI";
import { THEME } from "../theme";

// Thanh điều hướng của trang quản trị.
//
// Trước đây là một danh sách PHẲNG 18 mục, xếp không theo trật tự nào rõ ràng:
// "Doanh thu ngày" (thỉnh thoảng mới xem) nằm thứ 2, còn "Đơn hàng" (mở liên tục
// cả ngày) tụt xuống thứ 8; "Nhập kho" và "Xuất kho" cách "Nguyên liệu" tới 4
// mục dù cùng một việc; "Khách hàng" và "Nhân viên" dùng chung một icon. Cộng
// lại 18×40px + phần đầu ≈ 792px, tràn khỏi màn hình laptop 768px nên lúc nào
// cũng phải cuộn mới thấy hết.
//
// Cách sắp xếp lại:
//   - Việc làm HẰNG NGÀY nằm ngoài cùng, không phải mở nhóm: Trang chủ, Đơn
//     hàng, Khách hàng.
//   - Phần còn lại gom thành 4 nhóm theo đúng cách người ta nghĩ về công việc:
//     Kho / Thực đơn / Báo cáo / Quản trị.
//   - Nhóm chứa trang đang mở tự bung ra, nên luôn thấy mình đang ở đâu.
// Kết quả: 9 dòng khi các nhóm đóng, thay cho 18 dòng phẳng.

type MenuItem = Required<MenuProps>['items'][number];

// Trang nào thuộc nhóm nào - dùng cho việc tự bung nhóm chứa trang hiện tại.
const GROUP_OF_PATH: Record<string, string> = {
  '/ingredients': 'grp-kho',
  '/inventory': 'grp-kho',
  '/inventory-exports': 'grp-kho',
  '/products': 'grp-thuc-don',
  '/categories': 'grp-thuc-don',
  '/recipes': 'grp-thuc-don',
  '/promotions': 'grp-thuc-don',
  '/daily-revenue': 'grp-bao-cao',
  '/reports': 'grp-bao-cao',
  '/shipping-cost': 'grp-bao-cao',
  '/data-health': 'grp-bao-cao',
  '/branches': 'grp-quan-tri',
  '/staffs': 'grp-quan-tri',
  '/activity-logs': 'grp-quan-tri',
  '/api-key': 'grp-quan-tri',
};

export default function Sidebar() {
  const location = useLocation();
  const { sidebarCollapsed, setMobileSidebarOpen } = useAuth();
  const { isStaff, displayName } = useCurrentUser();
  const isMobile = useIsMobile();

  // On mobile the drawer is either fully open (280px, full labels) or fully hidden (0px) -
  // there's no icon-only rail state, so ignore the persisted desktop collapse preference here.
  const effectiveCollapsed = isMobile ? false : sidebarCollapsed;

  // Số vấn đề đang làm sai số liệu, hiện ngay cạnh mục "Kiểm tra số liệu".
  // Không có con số này thì trang đó dễ bị quên hẳn, mà đó lại đúng là chỗ cho
  // biết doanh thu/lợi nhuận có đáng tin hay không.
  const [dataIssues, setDataIssues] = useState<number>(0);
  useEffect(() => {
    if (isStaff) return;
    // Hỏng thì im lặng bỏ qua - thanh điều hướng không được vỡ vì một con số phụ.
    reportAPI.getDataHealth().then((d) => setDataIssues(d.total_issues || 0)).catch(() => {});
  }, [isStaff]);

  const items = useMemo<MenuItem[]>(() => {
    const link = (to: string, label: string) => <Link to={to}>{label}</Link>;

    const daily: MenuItem[] = [
      { key: '/dashboard', icon: <HomeOutlined />, label: link('/dashboard', 'Trang chủ') },
      { key: '/orders', icon: <ShoppingCartOutlined />, label: link('/orders', 'Đơn hàng') },
      { key: '/customers', icon: <TeamOutlined />, label: link('/customers', 'Khách hàng') },
    ];

    const warehouse: MenuItem = {
      key: 'grp-kho',
      icon: <InboxOutlined />,
      label: 'Kho',
      children: [
        { key: '/ingredients', icon: <ExperimentOutlined />, label: link('/ingredients', 'Nguyên liệu') },
        { key: '/inventory', icon: <DownloadOutlined />, label: link('/inventory', 'Nhập kho') },
        { key: '/inventory-exports', icon: <UploadOutlined />, label: link('/inventory-exports', 'Xuất kho') },
      ],
    };

    const menuGroup: MenuItem = {
      key: 'grp-thuc-don',
      icon: <CoffeeOutlined />,
      label: 'Thực đơn',
      children: [
        { key: '/products', icon: <AppstoreOutlined />, label: link('/products', 'Sản phẩm') },
        { key: '/categories', icon: <TagsOutlined />, label: link('/categories', 'Danh mục') },
        { key: '/recipes', icon: <BookOutlined />, label: link('/recipes', 'Công thức') },
        { key: '/promotions', icon: <GiftOutlined />, label: link('/promotions', 'Khuyến mại') },
      ],
    };

    // Hai nhóm dưới chỉ dành cho chủ cửa hàng: nhân viên không xem doanh thu,
    // lợi nhuận, và không quản lý chi nhánh / tài khoản.
    const reports: MenuItem = {
      key: 'grp-bao-cao',
      icon: <BarChartOutlined />,
      label: 'Báo cáo',
      children: [
        { key: '/daily-revenue', icon: <LineChartOutlined />, label: link('/daily-revenue', 'Doanh thu ngày') },
        { key: '/shipping-cost', icon: <CarOutlined />, label: link('/shipping-cost', 'Phí ship & chi phí') },
        { key: '/reports', icon: <FileExcelOutlined />, label: link('/reports', 'Xuất báo cáo') },
        {
          key: '/data-health',
          icon: <SafetyCertificateOutlined />,
          label: (
            <Link to="/data-health" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span>Kiểm tra số liệu</span>
              {dataIssues > 0 && (
                <Tooltip title={`${dataIssues} vấn đề đang làm sai doanh thu, lợi nhuận hoặc tồn kho`}>
                  <Badge count={dataIssues} overflowCount={99} size="small" />
                </Tooltip>
              )}
            </Link>
          ),
        },
      ],
    };

    const admin: MenuItem = {
      key: 'grp-quan-tri',
      icon: <SettingOutlined />,
      label: 'Quản trị',
      children: [
        { key: '/branches', icon: <ClusterOutlined />, label: link('/branches', 'Chi nhánh') },
        { key: '/staffs', icon: <IdcardOutlined />, label: link('/staffs', 'Nhân viên') },
        { key: '/activity-logs', icon: <HistoryOutlined />, label: link('/activity-logs', 'Nhật ký thao tác') },
        { key: '/api-key', icon: <KeyOutlined />, label: link('/api-key', 'API Key') },
      ],
    };

    return [
      ...daily,
      { type: 'divider' },
      warehouse,
      menuGroup,
      ...(!isStaff ? [reports, admin] : []),
    ];
  }, [isStaff, dataIssues]);

  const [openKeys, setOpenKeys] = useState<string[]>(() => {
    const group = GROUP_OF_PATH[location.pathname];
    return group ? [group] : [];
  });

  useEffect(() => {
    const group = GROUP_OF_PATH[location.pathname];
    // Chỉ THÊM nhóm đang chứa trang hiện tại, không đóng các nhóm người dùng đã
    // chủ động mở - tự đóng sau lưng họ là kiểu hành xử gây khó chịu.
    if (group) setOpenKeys((prev) => (prev.includes(group) ? prev : [...prev, group]));
  }, [location.pathname]);

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Phần đầu cho biết đang đăng nhập bằng tài khoản nào, vai trò gì.
          Bản cũ ghi cứng "Admin / Quản trị cửa hàng" cho mọi người dùng. */}
      <div style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 12, overflow: 'hidden', flexShrink: 0 }}>
        <div style={{
          minWidth: 40, width: 40, height: 40, borderRadius: '50%', backgroundColor: '#dcfce7',
          display: 'flex', justifyContent: 'center', alignItems: 'center',
          color: THEME.primaryGreen, fontSize: 20, flexShrink: 0,
        }}>
          <ShopOutlined />
        </div>
        {!effectiveCollapsed && (
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span style={{
              fontWeight: 700, fontSize: 15, color: THEME.primaryGreen, lineHeight: 1.3,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {displayName}
            </span>
            <span style={{ fontSize: 12, color: THEME.textSecondary, whiteSpace: 'nowrap' }}>
              {isStaff ? 'Nhân viên' : 'Chủ cửa hàng'}
            </span>
          </div>
        )}
      </div>

      <Menu
        mode="inline"
        selectedKeys={[location.pathname]}
        openKeys={effectiveCollapsed ? [] : openKeys}
        onOpenChange={(keys) => setOpenKeys(keys as string[])}
        style={{ flex: 1, borderRight: 0, overflowY: 'auto', overflowX: 'hidden' }}
        inlineCollapsed={effectiveCollapsed}
        items={items}
        onClick={({ key }) => {
          // Bấm vào tên nhóm chỉ bung/đóng chứ không chuyển trang - chỉ đóng ngăn
          // kéo trên điện thoại khi thực sự điều hướng tới một trang.
          if (isMobile && String(key).startsWith('/')) setMobileSidebarOpen(false);
        }}
      />

      {/* Hướng dẫn ghim dưới cùng: đây là mục tra cứu, không phải việc hằng ngày,
          nên không chen vào giữa các nhóm nghiệp vụ. */}
      <div style={{ borderTop: `1px solid ${THEME.borderLight}`, flexShrink: 0 }}>
        <Menu
          mode="inline"
          selectedKeys={[location.pathname]}
          style={{ borderRight: 0 }}
          inlineCollapsed={effectiveCollapsed}
          items={[{ key: '/guide', icon: <ReadOutlined />, label: <Link to="/guide">Hướng dẫn nhanh</Link> }]}
          onClick={() => { if (isMobile) setMobileSidebarOpen(false); }}
        />
      </div>
    </div>
  );
}
