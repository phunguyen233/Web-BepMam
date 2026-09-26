/* Service worker cho trang quản trị.
 *
 * Hai việc duy nhất:
 *   1. Cho phép cài lên màn hình chính và mở được khi mất mạng (khung ứng dụng).
 *   2. Hiển thị thông báo đẩy khi có đơn mới, kể cả lúc đã đóng tab.
 *
 * NGUYÊN TẮC QUAN TRỌNG: KHÔNG BAO GIỜ cache dữ liệu API.
 * Đây là hệ thống tiền bạc và tồn kho - hiện một con số doanh thu cũ vì lấy từ
 * cache còn tệ hơn nhiều so với báo "mất mạng". Chỉ khung giao diện tĩnh mới
 * được cache.
 */

const CACHE_NAME = 'bepmam-admin-shell-v1';
const APP_SHELL = ['/', '/index.html', '/manifest.json', '/favicon.ico', '/logo192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // Bỏ qua lỗi từng tệp: một tệp thiếu không được làm hỏng cả lần cài đặt.
      .then((cache) => Promise.allSettled(APP_SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Dữ liệu động: luôn đi thẳng ra mạng, không đụng tới cache.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) return;

  // Điều hướng trang: ưu tiên mạng để luôn lấy bản mới nhất, mất mạng thì rơi về
  // khung ứng dụng đã cache (người dùng thấy giao diện kèm báo lỗi tải dữ liệu,
  // thay vì trang khủng long của trình duyệt).
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/index.html').then((res) => res || Response.error()))
    );
    return;
  }

  // Tài nguyên tĩnh (JS/CSS/ảnh): dùng cache trước cho nhanh, đồng thời tải bản
  // mới về cho lần sau.
  if (['style', 'script', 'image', 'font'].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = { title: 'Đơn hàng mới', body: 'Có đơn hàng mới cần xử lý.', url: '/orders' };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (error) {
    // Nội dung không phải JSON - vẫn báo bằng nội dung mặc định còn hơn im lặng.
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/logo192.png',
      badge: '/logo192.png',
      // tag theo mã đơn: cùng một đơn báo lại sẽ thay thế thông báo cũ thay vì
      // xếp chồng thành một dãy dài.
      tag: payload.tag || 'new-order',
      renotify: true,
      requireInteraction: true,
      data: { url: payload.url || '/orders' },
      vibrate: [200, 100, 200],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || '/orders';

  // Nếu đã có cửa sổ đang mở thì chuyển nó sang trang đơn hàng, thay vì mở thêm
  // một tab mới mỗi lần bấm thông báo.
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
