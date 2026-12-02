# ⚡ InstaTweaks (v3.2.0)

Extension dành cho trình duyệt Chromium (Chrome, Edge, Brave, Cốc Cốc...) giúp tối ưu hóa và nâng cấp trải nghiệm sử dụng Instagram Web trên máy tính.

---

## 🚀 Các Tính Năng Chính

### 🎬 1. Trình Điều Khiển Media Toàn Diện (Media Scrubber Slider)
* **Tua Video & Reels mượt mà**: Click hoặc kéo thanh trượt (Seekbar) đến mọi vị trí, có vạch buffer và hiển thị tooltip thời gian `mm:ss`.
* **Bộ điều khiển đa năng**: Phát/Tạm dừng (Play/Pause), tua nhanh lùi/tiến 5s (`-5s` / `+5s`), điều chỉnh tốc độ phát (`0.5x` đến `2x`), âm lượng và toàn màn hình (Fullscreen).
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

### 🛡️ 3. Cài đặt ẩn danh, tin nhắn và ảnh đại diện

Mở InstaTweaks bằng nút trên thanh điều hướng Instagram. Các mục đang có trong bảng cài đặt:

| Mục | Hành vi hiện tại |
| --- | --- |
| Xem Story ẩn danh | Chặn đánh dấu đã xem Story khi bật. Nhãn **Ghost Story** chỉ có chấm xanh và chữ; bấm nhãn để mở cài đặt. |
| Đọc tin nhắn ẩn danh | Ẩn trạng thái **Đã xem / Seen** khi mở chat. Nhãn **Ẩn danh / Anonymous** trên Direct và chat nổi đã bỏ icon, thu gọn khoảng đệm. Thao tác trả lời có cơ chế đồng bộ trạng thái đã xem. |
| Tự động lưu tin nhắn & ảnh | Mặc định tắt. Bật để tiện ích ghi nhận nội dung và lưu bản sao khi phát hiện tin nhắn bị thu hồi. |
| Lịch sử tin nhắn đã thu hồi | Nhóm theo người gửi, có avatar, số tin và thời điểm. Mở từng người để xem văn bản, ảnh, video hoặc âm thanh đã lưu; có nút phóng to ảnh và nghe thử khi dữ liệu tương ứng có sẵn. |
| Xóa bản sao | Xóa lịch sử của một người hoặc tất cả bản sao trong tài khoản Instagram hiện tại. Dữ liệu lưu cục bộ bằng IndexedDB trong trình duyệt, tách theo tài khoản. |
| Xem & Phóng to Avatar | Rê chuột rồi bấm **Xem ảnh / View photo**, hoặc `Alt + click` ảnh đại diện để mở ảnh lớn và tải về. Nút xem ảnh có nền xanh trong suốt, đậm hơn khi hover. Có hỗ trợ xem và tải ảnh bìa Highlight. |

Lịch sử thu hồi chỉ lưu được nội dung tiện ích đã ghi nhận khi tính năng đang bật. Tin đã thu hồi trước đó hoặc dữ liệu đính kèm chưa tải được có thể không khôi phục đầy đủ. Media xem một lần có nút mở khi tiện ích đã nhận được URL tương ứng; không bảo đảm lấy lại mọi media đã hết hạn. Chất lượng ảnh tải về phụ thuộc nguồn Instagram trả về.

### 🌐 4. Tiếng Việt / English

- Ô chọn ngôn ngữ nằm dưới **Hiển thị & Tải xuống**, dùng cùng khung, màu chữ và khoảng đệm với các cài đặt khác.
- Lần đầu, vùng trình duyệt `VN` chọn tiếng Việt; vùng khác chọn tiếng Anh. Nếu locale không có vùng, mã `vi` chọn tiếng Việt, các mã còn lại chọn tiếng Anh. Đây là vùng/ngôn ngữ trình duyệt, không phải định vị quốc gia bằng IP.
- Lựa chọn thủ công được lưu trong Chrome. Đổi ngôn ngữ sẽ tự tải lại tab hiện tại.
- Bản dịch áp dụng cho giao diện đang dùng, tooltip, nhãn hỗ trợ truy cập, trạng thái tải, lịch sử tin nhắn và thông báo của tiện ích. Nội dung tin nhắn, tên người dùng và dữ liệu người dùng được giữ nguyên.
- Phần mô tả trên trang quản lý extension theo ngôn ngữ Chrome.

### Các phần đang tạm ẩn

Studio sáng tạo/đăng bài, Watchlist, Scanner phân tích Followers/Following, Diff/Mutual và các nút Sao lưu/Khôi phục hiện không có lối mở trong bảng cài đặt. Mã nguồn vẫn được giữ lại; các phần này chưa nằm trong phạm vi bản dịch giao diện hiện tại. Chặn quảng cáo và làm nét video đã được gỡ khỏi tính năng đang dùng.

---

## 🛠️ Hướng Dẫn Cài Đặt

1. Tải repository về máy hoặc giải nén thư mục tiện ích.
2. Mở trình duyệt và truy cập `chrome://extensions` (hoặc `edge://extensions`).
3. Bật **Chế độ dành cho nhà phát triển (Developer mode)** ở góc phải trên.
4. Bấm **Tải tiện ích đã giải nén (Load unpacked)** và chọn thư mục `InstaTweaks`.
5. Truy cập `https://www.instagram.com` để trải nghiệm.

Sau khi cập nhật mã nguồn: bấm **Reload** tại trang quản lý extension, rồi tải lại tab Instagram để content script mới có hiệu lực. Tiện ích không dùng popup riêng ở nút thanh công cụ Chrome; cài đặt nằm trong giao diện Instagram.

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
node --test tests/test_display_features.js tests/test_feed_audio.js tests/test_i18n.js
node scripts/verify_codebase.js
```

Kiểm thử trên Chrome/Edge headless (Node.js 22+, Windows):

```powershell
node tests/run_feed_audio_browser.js
node tests/run_feed_audio_browser.js --edge
node tests/run_feed_audio_browser.js --i18n
node tests/run_feed_audio_browser.js --unsend
```

Bộ chạy tự mở máy chủ local và profile trình duyệt tạm, rồi tự dọn sau khi chạy. Không dùng tài khoản Instagram thật:

- Mặc định: phát âm thanh PCM thật, kiểm tra hai bài nhạc xen video qua nhiều lần quét DOM.
- `--i18n`: kiểm tra Việt–Anh, nhãn hỗ trợ truy cập, bố cục, giữ nguyên nội dung người dùng và lưu lựa chọn sau khi tải lại.
- `--unsend`: kiểm tra ghi nhận tin thu hồi, dữ liệu theo tài khoản, media lưu cục bộ, phóng to và xóa bản sao.
- Thêm `--edge` để chạy fixture tương ứng bằng Microsoft Edge.

## Tệp ngôn ngữ

- [scripts/i18n_messages.js](scripts/i18n_messages.js): nội dung Việt–Anh được dùng lúc chạy.
- [scripts/i18n.js](scripts/i18n.js): chọn ngôn ngữ mặc định, lưu lựa chọn, thay biến động và escape nội dung đưa vào HTML.
- [_locales](./_locales): mô tả extension theo ngôn ngữ Chrome.
- [docs/vietnamese-inventory.txt](docs/vietnamese-inventory.txt): bảng đối chiếu `tiếng Việt -> tiếng Anh` đã duyệt trong phiên triển khai.
- [docs/vietnamese-inventory.json](docs/vietnamese-inventory.json): bản rà soát có chuỗi gốc, nguồn tại thời điểm trích xuất và lý do giữ/tạm loại. Vị trí dòng có thể thay đổi sau khi chỉnh mã; đây không phải tệp được extension nạp.
