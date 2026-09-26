import axiosClient from '../api/axiosClient';

// Đăng ký nhận thông báo đẩy.
//
// Khác với thông báo qua socket hiện có (chỉ chạy khi tab đang mở), thông báo
// đẩy tới được cả khi đã đóng trình duyệt - đúng lúc chủ quán cần biết nhất.

// Chuỗi khóa VAPID ở dạng base64url, còn PushManager đòi Uint8Array.
const urlBase64ToUint8Array = (base64String: string): Uint8Array => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
};

export const isPushSupported = (): boolean =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const registerServiceWorker = async (): Promise<ServiceWorkerRegistration | null> => {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch (error) {
    console.error('[push] Không đăng ký được service worker:', error);
    return null;
  }
};

export const getPushStatus = async (): Promise<'unsupported' | 'denied' | 'subscribed' | 'available'> => {
  if (!isPushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    return existing ? 'subscribed' : 'available';
  } catch {
    return 'available';
  }
};

export type SubscribeResult = { ok: true } | { ok: false; reason: string };

export const subscribeToPush = async (): Promise<SubscribeResult> => {
  if (!isPushSupported()) {
    return { ok: false, reason: 'Trình duyệt này không hỗ trợ thông báo đẩy. Hãy dùng Chrome, Edge hoặc Safari bản mới.' };
  }

  // Máy chủ chưa cấu hình khóa VAPID thì có xin quyền cũng vô ích - hỏi trước.
  let publicKey = '';
  try {
    const res = await axiosClient.get('/push/public-key');
    if (!res.data?.configured || !res.data?.publicKey) {
      return { ok: false, reason: 'Máy chủ chưa bật tính năng thông báo đẩy. Cần cấu hình khóa VAPID trước.' };
    }
    publicKey = res.data.publicKey;
  } catch {
    return { ok: false, reason: 'Không hỏi được cấu hình thông báo từ máy chủ. Kiểm tra kết nối rồi thử lại.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      reason: 'Bạn đã từ chối quyền thông báo. Để bật lại, vào phần cài đặt quyền của trình duyệt cho trang này rồi thử lại.',
    };
  }

  try {
    const registration = (await registerServiceWorker()) || (await navigator.serviceWorker.ready);
    if (!registration) return { ok: false, reason: 'Không khởi tạo được service worker.' };

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        // Bắt buộc phải true: trình duyệt không cho gửi thông báo "im lặng".
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
    }

    await axiosClient.post('/push/subscribe', subscription.toJSON());
    return { ok: true };
  } catch (error: any) {
    console.error('[push] Đăng ký thất bại:', error);
    return { ok: false, reason: error?.response?.data?.error || 'Không đăng ký được thông báo. Vui lòng thử lại.' };
  }
};

export const unsubscribeFromPush = async (): Promise<void> => {
  if (!isPushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    // Báo cho server trước rồi mới huỷ ở trình duyệt: ngược lại thì endpoint đã
    // mất, server không còn gì để xoá và sẽ giữ một bản ghi rác mãi.
    await axiosClient.post('/push/unsubscribe', { endpoint: subscription.endpoint }).catch(() => {});
    await subscription.unsubscribe();
  } catch (error) {
    console.error('[push] Hủy đăng ký thất bại:', error);
  }
};
