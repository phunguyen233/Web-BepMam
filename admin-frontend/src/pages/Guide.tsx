import React from 'react';
import { Card, Typography, Steps, Tag, Alert, Collapse, Table, Space } from 'antd';
import {
  ClockCircleOutlined,
  CarOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  BulbOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { THEME } from '../theme';
import useCurrentUser from '../hooks/useCurrentUser';

const { Title, Paragraph, Text } = Typography;

// Trang giải thích cách hệ thống vận hành, viết cho người dùng cuối (chủ quán và
// nhân viên) chứ không phải cho lập trình viên.
//
// Lý do có trang này: toàn bộ phần quản trị trước đây không có một dòng chú thích
// nào - không chỗ nào nói "Xác nhận xử lý" sẽ trừ những gì, "Vật tư" khác
// "Nguyên liệu" ra sao, hay phải làm gì khi báo thiếu nguyên liệu. Nhân viên mới
// buộc phải có người kèm tay chỉ việc.

const STATUS_ROWS = [
  {
    key: 'pending',
    icon: <ClockCircleOutlined style={{ color: THEME.warning }} />,
    name: 'Chờ xác nhận',
    meaning: 'Đơn vừa được tạo (từ web bán hàng hoặc do nhân viên nhập tay). Kho CHƯA bị trừ.',
    action: 'Kiểm tra đơn rồi bấm "Xác nhận xử lý (trừ kho)". Đây là trạng thái duy nhất còn sửa được món trong đơn.',
  },
  {
    key: 'shipping',
    icon: <CarOutlined style={{ color: THEME.info }} />,
    name: 'Đang giao',
    meaning: 'Kho ĐÃ bị trừ nguyên liệu, túi đóng gói và vật tư. Giá vốn của đơn đã được khoá lại.',
    action: 'Khi khách nhận được hàng, bấm "Hoàn thành" và nhập phí giao hàng thực tế đã trả cho shipper.',
  },
  {
    key: 'completed',
    icon: <CheckCircleOutlined style={{ color: THEME.success }} />,
    name: 'Hoàn thành',
    meaning: 'Đơn đã xong. Đây là trạng thái DUY NHẤT được tính vào doanh thu và lợi nhuận.',
    action: 'Không cần làm gì thêm. Đơn không thể chuyển sang trạng thái khác.',
  },
  {
    key: 'cancelled',
    icon: <CloseCircleOutlined style={{ color: THEME.danger }} />,
    name: 'Đã hủy',
    meaning: 'Đơn bị huỷ. Nếu trước đó đã trừ kho thì nguyên liệu được hoàn lại tự động, mã khuyến mại cũng được trả lại lượt dùng.',
    action: 'Không có đường quay lại. Khách muốn mua tiếp thì phải tạo đơn mới.',
  },
];

const TERMS = [
  {
    term: 'Nguyên liệu',
    detail: 'Thứ được pha chế/nấu nên món ăn, đồ uống: sữa, trà, đường, bột... Quản lý ở trang Nguyên liệu, nhập vào ở trang Nhập kho.',
  },
  {
    term: 'Vật tư (vật tư đóng gói)',
    detail: 'Thứ dùng để đóng gói chứ không ăn được: ly, nắp, ống hút, hộp, túi, thìa. Khác hoàn toàn với Nguyên liệu, và được khai báo riêng khi xác nhận xử lý đơn.',
  },
  {
    term: 'Túi/lô đóng gói',
    detail: 'Món đã pha chế sẵn và đóng thành lô để bán nhanh. Khi có đơn, hệ thống lấy từ lô có sẵn trước, hết mới trừ tới nguyên liệu thô theo công thức.',
  },
  {
    term: 'Giá vốn',
    detail: 'Tiền nguyên liệu thực tế đã trừ khỏi kho cho một đơn, được KHOÁ LẠI đúng lúc bấm "Xác nhận xử lý". Giá nhập tháng sau có tăng cũng không làm lợi nhuận đơn cũ đổi theo.',
  },
  {
    term: 'Lợi nhuận',
    detail: 'Tổng tiền đơn − giá vốn nguyên liệu − chi phí vật tư − phí giao hàng thực tế. Chỉ tính trên đơn đã hoàn thành.',
  },
  {
    term: 'Ngưỡng cảnh báo',
    detail: 'Mức tồn kho tối thiểu bạn tự đặt cho mỗi nguyên liệu. Xuống tới hoặc dưới mức này, nguyên liệu sẽ hiện trong danh sách "cần nhập" ở trang chủ và trang Doanh thu ngày.',
  },
  {
    term: 'Chi nhánh',
    detail: 'Ô chọn ở góc trên bên phải. Chọn một chi nhánh thì mọi số liệu trên mọi trang đều chỉ tính riêng chi nhánh đó. Nhân viên bị gán cứng vào chi nhánh của mình và không đổi được.',
  },
];

const TROUBLESHOOTING = [
  {
    key: 'stock',
    label: 'Báo "Không đủ nguyên liệu" khi xác nhận đơn',
    content: (
      <>
        <Paragraph>
          Hệ thống liệt kê rõ từng nguyên liệu còn thiếu, kèm số đang có và số cần dùng.
          <Text strong> Kho chưa bị trừ gì cả</Text>, đơn vẫn nằm nguyên ở trạng thái Chờ xác nhận.
        </Paragraph>
        <Paragraph>
          Cách xử lý: vào <Link to="/inventory">Nhập kho</Link> ghi phiếu nhập cho những nguyên liệu
          đó, rồi quay lại bấm xác nhận. Nếu thực tế trong bếp vẫn còn hàng mà hệ thống báo hết,
          nghĩa là có phiếu nhập chưa được ghi — hãy ghi bổ sung thay vì bỏ qua, nếu không giá vốn
          và lợi nhuận sẽ sai.
        </Paragraph>
      </>
    ),
  },
  {
    key: 'slow',
    label: 'Mở web buổi sáng thấy quay vòng rất lâu, hoặc báo đăng nhập sai',
    content: (
      <Paragraph>
        Máy chủ tự ngủ khi không có ai dùng, nên lần truy cập đầu tiên trong ngày cần khoảng
        <Text strong> 30–60 giây</Text> để khởi động. Hãy đợi, đừng bấm lại nhiều lần. Nếu màn hình
        đăng nhập báo lỗi, hãy đọc kỹ: hệ thống chỉ nói "Email hoặc mật khẩu không đúng" khi máy chủ
        thật sự từ chối; còn lại sẽ ghi rõ là mất mạng hay máy chủ đang khởi động.
      </Paragraph>
    ),
  },
  {
    key: 'mismatch',
    label: 'Số liệu ở hai trang khác nhau',
    content: (
      <>
        <Paragraph>Hãy kiểm tra ba thứ, gần như luôn là một trong số đó:</Paragraph>
        <ul style={{ paddingLeft: 20, lineHeight: 1.9 }}>
          <li><Text strong>Chi nhánh đang chọn</Text> ở góc trên bên phải có giống nhau không.</li>
          <li><Text strong>Khoảng thời gian</Text> đang lọc ở mỗi trang.</li>
          <li>
            <Text strong>Trạng thái đơn</Text>: mọi con số doanh thu và lợi nhuận trong hệ thống
            chỉ tính đơn <Text strong>đã hoàn thành</Text>. Nếu một trang hiện "12 đơn" mà doanh thu
            thấp, phần lớn số đơn đó đang còn chờ xác nhận hoặc đã huỷ.
          </li>
        </ul>
      </>
    ),
  },
  {
    key: 'notification',
    label: 'Không nghe thấy thông báo khi có đơn mới',
    content: (
      <Paragraph>
        Xem dải băng dưới cùng trang chủ. Nếu ghi <Text strong>"Mất kết nối"</Text> thì kênh thông
        báo đang đứt — đơn mới vẫn được ghi nhận bình thường nhưng sẽ không tự hiện lên, hãy bấm
        "Tải lại số liệu". Nếu ghi "Đã kết nối" mà vẫn không nghe tiếng, kiểm tra xem trình duyệt có
        đang chặn âm thanh và quyền thông báo của trang này không.
      </Paragraph>
    ),
  },
  {
    key: 'delete',
    label: 'Không xoá được một mục, báo lỗi ràng buộc',
    content: (
      <Paragraph>
        Mục đó đang được dùng ở nơi khác — ví dụ nguyên liệu đang nằm trong một công thức, hoặc
        sản phẩm đã xuất hiện trong đơn hàng cũ. Đây là chủ ý: xoá đi sẽ làm hỏng số liệu lịch sử.
        Hãy gỡ liên kết trước (sửa công thức, v.v.), hoặc nếu chỉ muốn ngừng bán thì
        <Text strong> tắt hiển thị</Text> sản phẩm thay vì xoá.
      </Paragraph>
    ),
  },
];

// Bảng phân quyền, hiển thị đúng những gì backend thật sự cho phép
// (xem middleware/authMiddleware.js và utils/redactForRole.js).
const STAFF_CAN = [
  'Xem và xử lý đơn hàng: xác nhận, trừ kho, hoàn thành, hủy',
  'Tạo đơn hàng mới và áp mã khuyến mại cho khách',
  'Nhập kho nguyên liệu và vật tư, xuất kho',
  'Xem tồn kho nguyên liệu, thêm nguyên liệu mới khi nhập hàng',
  'Xem công thức từng món để biết định lượng',
  'Đóng gói thành lô, quản lý vật tư đóng gói',
  'Xem và thêm sản phẩm, danh mục, khách hàng',
];

const STAFF_CANNOT = [
  'Xem doanh thu, lợi nhuận, giá vốn — kể cả trên từng đơn hàng',
  'Vào trang Doanh thu ngày, Báo cáo, Nhật ký thao tác',
  'Sửa hoặc xóa công thức (vì công thức quyết định giá vốn)',
  'Xóa nguyên liệu, xóa vật tư',
  'Tạo, sửa hoặc bật/tắt mã khuyến mại',
  'Quản lý nhân viên, chi nhánh, API key',
];

const Guide: React.FC = () => {
  const { isStaff } = useCurrentUser();

  return (
  <div style={{ maxWidth: 900 }}>
    <Title level={3} style={{ marginBottom: 4 }}>Hướng dẫn nhanh</Title>
    <Paragraph type="secondary">
      Những thứ cần biết để vận hành cửa hàng trên hệ thống này. Đọc một lần là đủ dùng.
    </Paragraph>

    <Card
      variant="borderless"
      style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 20 }}
      title={isStaff ? 'Tài khoản nhân viên của bạn làm được gì' : 'Tài khoản nhân viên làm được gì'}
    >
      {!isStaff && (
        <Paragraph type="secondary" style={{ marginTop: -4 }}>
          Đây là phạm vi của tài khoản nhân viên. Bạn là chủ cửa hàng nên không bị giới hạn nào.
        </Paragraph>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 20 }}>
        <div>
          <Tag color="green" bordered={false} style={{ marginBottom: 10 }}>Được phép</Tag>
          <ul style={{ paddingLeft: 20, lineHeight: 1.9, margin: 0, color: THEME.textSecondary }}>
            {STAFF_CAN.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
        <div>
          <Tag color="red" bordered={false} style={{ marginBottom: 10 }}>Không được phép</Tag>
          <ul style={{ paddingLeft: 20, lineHeight: 1.9, margin: 0, color: THEME.textSecondary }}>
            {STAFF_CANNOT.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      </div>
      <Alert
        type="info"
        showIcon
        icon={<BulbOutlined />}
        style={{ marginTop: 16 }}
        message="Gặp thông báo “Chỉ chủ cửa hàng mới được…”?"
        description="Không phải lỗi. Đó là những việc có hệ quả lâu dài (đổi công thức, xóa nguyên liệu, tạo khuyến mại) nên được để dành cho chủ quán. Hãy báo chủ quán làm giúp."
      />
    </Card>

    <Card
      variant="borderless"
      style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 20 }}
      title="Quy trình một đơn hàng"
    >
      <Steps
        direction="vertical"
        size="small"
        current={-1}
        items={[
          {
            title: 'Đơn được tạo',
            description: 'Khách đặt trên web bán hàng, hoặc nhân viên bấm "Thêm đơn hàng". Đơn ở trạng thái Chờ xác nhận, kho chưa bị động tới.',
          },
          {
            title: 'Xác nhận xử lý (trừ kho)',
            description: 'Kiểm tra đơn, khai báo vật tư đóng gói đã dùng, rồi xác nhận. Hệ thống trừ nguyên liệu theo công thức và khoá giá vốn của đơn. Từ đây không sửa món trong đơn được nữa.',
          },
          {
            title: 'Hoàn thành',
            description: 'Khi khách đã nhận hàng, nhập phí giao hàng thực tế rồi bấm Hoàn thành. Lúc này doanh thu và lợi nhuận mới được ghi nhận.',
          },
        ]}
      />
      <Alert
        type="info"
        showIcon
        icon={<BulbOutlined />}
        style={{ marginTop: 8 }}
        message="Vì sao phải chia làm ba bước?"
        description="Để kho luôn khớp với thực tế bếp, và để giá vốn được chốt đúng tại thời điểm lấy hàng ra dùng — nhờ vậy lợi nhuận của đơn cũ không bị sai lệch khi giá nhập thay đổi về sau."
      />
    </Card>

    <Card
      variant="borderless"
      style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 20 }}
      title="Bốn trạng thái đơn hàng"
    >
      <Table
        size="small"
        pagination={false}
        scroll={{ x: 'max-content' }}
        dataSource={STATUS_ROWS}
        columns={[
          {
            title: 'Trạng thái',
            dataIndex: 'name',
            width: 160,
            render: (name: string, row: any) => (
              <Space size={6}>{row.icon}<Text strong>{name}</Text></Space>
            ),
          },
          { title: 'Nghĩa là gì', dataIndex: 'meaning' },
          { title: 'Bạn cần làm gì', dataIndex: 'action' },
        ]}
      />
    </Card>

    <Card
      variant="borderless"
      style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 20 }}
      title="Thuật ngữ trong hệ thống"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {TERMS.map((item) => (
          <div key={item.term}>
            <Tag color="green" bordered={false} style={{ marginBottom: 4 }}>{item.term}</Tag>
            <div style={{ color: THEME.textSecondary, lineHeight: 1.7 }}>{item.detail}</div>
          </div>
        ))}
      </div>
    </Card>

    <Card
      variant="borderless"
      style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle, marginBottom: 20 }}
      title="Gặp lỗi thì làm gì"
    >
      <Collapse
        accordion
        ghost
        items={TROUBLESHOOTING.map((item) => ({
          key: item.key,
          label: <Text strong>{item.label}</Text>,
          children: item.content,
        }))}
      />
    </Card>

    {!isStaff && (
    <Card
      variant="borderless"
      style={{ borderRadius: THEME.radiusPanel, boxShadow: THEME.shadowSubtle }}
      title="Đọc báo cáo sao cho đúng"
    >
      <ul style={{ paddingLeft: 20, lineHeight: 2, color: THEME.textSecondary, margin: 0 }}>
        <li>
          <Text strong>Doanh thu</Text> ở mọi nơi trong hệ thống đều chỉ tính đơn đã hoàn thành —
          đơn đang chờ và đơn đã huỷ không được cộng vào.
        </li>
        <li>
          <Text strong><Link to="/daily-revenue">Doanh thu ngày</Link></Text> là chỗ xem nhanh nhất:
          doanh thu, lợi nhuận, giờ cao điểm và món bán chạy của một ngày, có nút lùi/tiến để so
          với hôm qua và cùng thứ tuần trước.
        </li>
        <li>
          <Text strong><Link to="/reports">Báo cáo</Link></Text> dùng khi cần xuất file Excel. Hãy
          bấm "Xem kết quả" để xem số ngay trên màn hình trước, thấy đúng rồi mới tải file.
        </li>
        <li>
          Mọi báo cáo đều tính theo <Text strong>chi nhánh đang chọn</Text> ở góc trên bên phải.
        </li>
        <li>
          Ngày giờ trong hệ thống dùng <Text strong>giờ Việt Nam</Text>. Một đơn đặt lúc 1 giờ sáng
          được tính vào đúng ngày hôm đó, không phải hôm trước.
        </li>
      </ul>
    </Card>
    )}
  </div>
  );
};

export default Guide;
