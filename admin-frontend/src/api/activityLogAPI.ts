import axiosClient from './axiosClient';

export interface ActivityLog {
  id: number;
  shop_id: number;
  branch_id: number | null;
  branch_name: string | null;
  user_id: number | null;
  user_name: string | null;
  user_role: string | null;
  action: string;
  entity_type: string;
  entity_id: number | null;
  entity_label: string | null;
  /** Chi tiết thay đổi; hình dạng khác nhau tuỳ loại thao tác. */
  detail: Record<string, any> | null;
  created_at: string;
}

export interface ActivityLogPage {
  data: ActivityLog[];
  total: number;
  page: number;
  limit: number;
  action_labels: Record<string, string>;
  /** Có giá trị khi chưa chạy migration tạo bảng nhật ký. */
  setup_required?: string;
}

export const activityLogAPI = {
  getPage: async (query: {
    page: number;
    limit: number;
    action?: string;
    from?: string;
    to?: string;
    q?: string;
  }): Promise<ActivityLogPage> => {
    const res = await axiosClient.get('/activity-logs', { params: query });
    return res.data;
  },
};

export default activityLogAPI;
