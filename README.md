# ⚡ InstaTweaks (v3.2.0)

Extension dành cho trình duyệt Chromium (Chrome, Edge, Brave, Cốc Cốc...) giúp tối ưu hóa và nâng cấp trải nghiệm sử dụng Instagram Web trên máy tính.

---

## 🚀 Các Tính Năng Chính

### 🎬 1. Trình Điều Khiển Media Toàn Diện (Media Scrubber Slider)
* **Tua Video & Reels mượt mà**: Click hoặc kéo thanh trượt (Seekbar) đến mọi vị trí, có vạch buffer và hiển thị tooltip thời gian `mm:ss`.
* **Bộ điều khiển đa năng**: Phát/Tạm dừng (Play/Pause), tua nhanh lùi/tiến 5s (`-5s` / `+5s`), điều chỉnh tốc độ phát (`0.75x` đến `2x`), âm lượng và toàn màn hình (Fullscreen).
* **Phím tắt nhanh khi xem video**:
  * `Space`: Phát / Tạm dừng.
  * `←` / `→`: Tua lùi 5s / Tua tới 5s.
  * `↑` / `↓`: Tăng / Giảm âm lượng 10%.
  * `M`: Bật / Tắt tiếng (Mute/Unmute).
* **Tua Story & Highlights**: Thanh trượt kính mờ (Glassmorphism Pill) nổi ở đáy khung hình, hỗ trợ tua cả Story video lẫn ảnh có chèn nhạc.
* **Tua nhạc bài viết Bảng tin (Feed)**: Kéo trượt thanh tiến trình dưới ảnh để tua trực tiếp bài hát đến đoạn điệp khúc.

### 📥 2. Tải Dữ Liệu Chất Lượng Cao (Downloader)
* **Tải nhanh một chạm**: Nút tải tích hợp trực tiếp trên bài viết, Reel, Story và Highlights với chất lượng gốc cao nhất.
* **Tải trọn gói Profile (.ZIP)**: Nút "Tải Profile" ngay đầu trang cá nhân:
  * Tải tất cả (Ảnh, Video, Story 24h, Highlights) gói gọn trong 1 file `.ZIP`.
  * Lọc linh hoạt: Chỉ tải Ảnh, Chỉ tải Video/Reels, hoặc Chỉ tải Story & Highlights.
  * Giới hạn số lượng bài viết tùy chọn (12, 30, 50 hoặc Toàn bộ).
  * Bảng điều khiển tiến trình thời gian thực (hiển thị % và dung lượng nén).

### 🛡️ 3. Tiện Ích Trải Nghiệm & Bảo Mật (V3 Drawer Menu)
* **Xem Story Ẩn danh**: Xem Story của người khác mà không lưu lại tên trong danh sách đã xem.
* **Đọc Tin nhắn Ẩn danh**: Đọc tin nhắn DM mà không gửi trạng thái "Đã xem" (Seen) cho đối phương.
* **Xem Avatar Full HD**: Nhấp vào ảnh đại diện của tài khoản bất kỳ để xem và tải ảnh gốc cỡ lớn.

---

## 🛠️ Hướng Dẫn Cài Đặt

1. Tải repository về máy hoặc giải nén thư mục tiện ích.
2. Mở trình duyệt và truy cập `chrome://extensions` (hoặc `edge://extensions`).
3. Bật **Chế độ dành cho nhà phát triển (Developer mode)** ở góc phải trên.
4. Bấm **Tải tiện ích đã giải nén (Load unpacked)** và chọn thư mục `InstaTweaks`.
5. Truy cập `https://www.instagram.com` để trải nghiệm.

### Nạp lại extension qua PowerShell trên Windows

Chạy ở thư mục gốc dự án với Google Chrome và Node.js 22 trở lên.

#### Chrome dùng hằng ngày

1. Trên Chrome 144 trở lên, mở `chrome://inspect/#remote-debugging` trong cửa sổ đang dùng và bật **Enable remote debugging**.
2. Trong hồ sơ đó, bảo đảm InstaTweaks đã được **Load unpacked** từ thư mục gốc dự án tại `chrome://extensions/`.
3. Chạy lệnh dưới đây và chọn **Allow** nếu Chrome hỏi xác nhận kết nối.

```powershell
node scripts/reload_extension.js --daily --refresh-instagram
```

`--daily` kết nối với Chrome đang chạy qua thư mục dữ liệu mặc định của Chrome trên Windows. Phiên đăng nhập hiện tại được giữ nguyên. Thêm `--if-running` để lệnh bỏ qua khi Chrome chưa cung cấp điểm kết nối CDP. Quyền xác nhận kết nối do Chrome quản lý. Xem [hướng dẫn kết nối của Chrome](https://developer.chrome.com/docs/devtools/agents/use-cases/auto-connect).

#### Chrome phát triển riêng

```powershell
node scripts/reload_extension.js
```

Lần đầu, lệnh mở một profile Chrome phát triển riêng. Trên trang **Extensions** vừa mở, bật **Developer mode**, chọn **Load unpacked**, rồi chọn thư mục gốc InstaTweaks. Chạy lại lệnh để nạp lại extension. Các lần sau, lệnh tự nhận diện extension theo thư mục nguồn và nạp lại qua Chrome DevTools Protocol.

- Dùng `--if-running` để bỏ qua khi Chrome phát triển đang đóng.
- Cả hai chế độ đều hỗ trợ `--refresh-instagram` để tải lại các tab `www.instagram.com` trong hồ sơ vừa nạp tiện ích và chạy content script mới.

## Kiểm thử

```powershell
node --test tests/test_display_features.js tests/test_feed_audio.js
node scripts/verify_codebase.js
```

Kiểm thử phát nhạc Home bằng âm thanh PCM thật trên Chrome/Edge headless (Node.js 22+, Windows):

```powershell
node tests/run_feed_audio_browser.js
node tests/run_feed_audio_browser.js --edge
```

Bộ chạy tự mở máy chủ local và profile trình duyệt tạm, kiểm tra hai bài nhạc xen video qua nhiều lần quét DOM, rồi tự dọn sau khi chạy. Đây là fixture local, không dùng tài khoản Instagram.
