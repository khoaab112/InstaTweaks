# Phát triển InstaTweaks

[← README](../README.md)

## Nguồn hướng dẫn cài tiện ích

- [Chrome: mở chrome://extensions và tải tiện ích đã giải nén](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
- [Edge: edge://extensions và Load unpacked](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging).
- [Brave: trang brave://extensions](https://github.com/brave/brave-browser/wiki/How-to-submit-a-perf-bug).
- [Cốc Cốc: trang coccoc://extensions](https://blog.coccoc.com/cach-tai-nhac-tai-video-ve-may/).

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
node tests/run_feed_audio_browser.js --profile
node tests/run_feed_audio_browser.js --unsend
```

Bộ chạy tự mở máy chủ local và profile trình duyệt tạm, rồi tự dọn sau khi chạy. Không dùng tài khoản Instagram thật:

- Mặc định: phát âm thanh PCM thật, kiểm tra hai bài nhạc xen video qua nhiều lần quét DOM.
- `--i18n`: kiểm tra Việt–Anh, nhãn hỗ trợ truy cập, bố cục, giữ nguyên nội dung người dùng và lưu lựa chọn sau khi tải lại.
- `--profile` kiểm tra vị trí nút Tải Profile, tài khoản trong hộp thoại và việc gắn lại nút khi Instagram thay đổi bố cục.
- `--unsend`: kiểm tra ghi nhận tin thu hồi, dữ liệu theo tài khoản, media lưu cục bộ, phóng to và xóa bản sao.
- Thêm `--edge` để chạy fixture tương ứng bằng Microsoft Edge.

## Tệp ngôn ngữ

- [scripts/i18n_messages.js](../scripts/i18n_messages.js): nội dung Việt–Anh được dùng lúc chạy.
- [scripts/i18n.js](../scripts/i18n.js): chọn ngôn ngữ mặc định, lưu lựa chọn, thay biến động và escape nội dung đưa vào HTML.
- [_locales](../_locales): mô tả extension theo ngôn ngữ Chrome.
- [docs/vietnamese-inventory.txt](../docs/vietnamese-inventory.txt): bảng đối chiếu `tiếng Việt -> tiếng Anh` đã duyệt trong phiên triển khai.
- [docs/vietnamese-inventory.json](../docs/vietnamese-inventory.json): bản rà soát có chuỗi gốc, nguồn tại thời điểm trích xuất và lý do giữ/tạm loại. Vị trí dòng có thể thay đổi sau khi chỉnh mã; đây không phải tệp được extension nạp.
