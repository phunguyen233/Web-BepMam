import React from 'react';
import ReactDOM from 'react-dom/client';import 'antd/dist/reset.css';import './index.css';
import App from './App';
import reportWebVitals from './reportWebVitals';

const root = ReactDOM.createRoot(
  document.getElementById('root') as HTMLElement
);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();

// Đăng ký service worker: cho phép cài lên màn hình chính điện thoại và nhận
// thông báo đẩy. Chạy sau khi tải xong để không tranh băng thông với lần vẽ đầu.
//
// CHỈ bật ở bản build production.
//
// Ở chế độ phát triển, service worker sẽ phục vụ lại bundle JS/CSS đã cache, nên
// sửa code xong tải lại trang vẫn thấy bản cũ - lỗi kiểu này rất khó lần ra vì
// trông hệt như "web hỏng". Nhánh dev bên dưới còn chủ động gỡ bỏ service worker
// nếu trước đó lỡ đăng ký, để máy không bị kẹt ở bản cũ.
if ('serviceWorker' in navigator) {
  if (process.env.NODE_ENV === 'production') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((error) => {
        console.warn('Không đăng ký được service worker:', error);
      });
    });
  } else {
    navigator.serviceWorker.getRegistrations()
      .then((registrations) => registrations.forEach((registration) => registration.unregister()))
      .catch(() => {});
  }
}
