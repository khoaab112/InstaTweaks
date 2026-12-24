# Changelog

## v3.4.1 — 2026-12-24

### Tiếng Việt

- Sửa lỗi mất âm thanh khi Story tự động chuyển sang video tiếp theo, kể cả khi thao tác kích hoạt âm thanh ban đầu đã hết hiệu lực.
- Phiên âm thanh Story độc lập với trạng thái tắt tiếng của Feed/Reels và tự đặt lại khi rời Story.
- Không tự bật tiếng video tải trước, video trong Studio hoặc video người dùng đã chủ động tắt tiếng. Tôn trọng cài đặt tự động bật tiếng.
- Bổ sung kiểm thử hồi quy cho âm thanh Story.

### English

- Fixed audio loss when Stories auto-advance to the next video, including after transient user activation expires.
- Story audio sessions are independent of Feed/Reels mute state and reset when leaving Stories.
- Avoid automatically unmuting preloaded videos, Studio previews, and explicitly muted videos; respect the auto-unmute setting.
- Added Story audio regression tests.
