# Reading → Grok TTS Bridge (Chrome Extension)

Extension mini giúp tự động hóa quy trình:
**Bấm dấu `·` (hoặc gõ phím trong Typing Mode) trên trang Reading → tự gửi sang tab Grok Text-to-Speech (`console.x.ai/.../voice/text-to-speech`) → tự bấm `Generate audio` và phát âm thanh**, hoàn toàn **không cần chuyển tab**.

## Cài đặt nhanh (30 giây)

1. Mở Chrome và truy cập `chrome://extensions`
2. Bật **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
3. Nhấn **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục:
   ```
   d:\Projects\personal\reading\extensions\grok-tts-bridge
   ```
4. *(Tùy chọn)* Ghim (Pin) biểu tượng extension (màu cam) lên thanh công cụ Chrome để bật/tắt nhanh các chế độ.
5. *(Tùy chọn nếu bạn mở file `.html` trực tiếp từ ổ đĩa `file://`)*: Vào **Details** của extension → bật **Allow access to file URLs**.

> **Lưu ý khi cài song song với `google-ai-studio-tts-bridge` hoặc `openai-tts-bridge`:** Nếu bạn cài nhiều extension cầu nối cùng lúc, hãy tắt tạm công tắc trên popup của các extension không dùng để tránh bấm dấu `·` bị gửi sang nhiều tab cùng lúc.

## Cách sử dụng

1. Mở 2 tab như bình thường:
   - Tab 1: Trang đọc (`https://minhducctchv.github.io/reading/...` hoặc `localhost`)
   - Tab 2: Grok Text-to-Speech (`https://console.x.ai/team/<team-id>/voice/text-to-speech`) — chọn sẵn giọng đọc (`Voice and language`), tốc độ / định dạng (`Output settings`), và **nhấn thử `Generate audio` 1 lần** để Chrome mở khóa `AudioContext` cho phép phát âm thanh ở nền.
2. Quay lại Tab 1 và dùng trực tiếp:
   - **Bấm dấu `·`** cuối bất kỳ cụm nào: vừa copy như cũ, vừa tự động dán vào ô `Enter text to convert here...`, bấm `Generate audio` (hoặc `Regenerate`) và tự phát âm thanh.
   - **Phím tắt (không cần rời tay khỏi bàn phím trong Typing Mode):**
     - `Alt + S`: Đọc cụm đang gõ (`.is-typing-active`) hoặc cụm vừa chọn gần nhất.
     - `Alt + R`: Nghe lại âm thanh vừa tạo ngay lập tức.
     - `Alt + A`: Bật / tắt **Auto-read** (tự động đọc ngay khi gõ xong 1 cụm và nhảy sang cụm tiếp theo).
     - `Alt + N` / `Alt + P`: Đọc cụm tiếp theo / cụm trước đó.

## Mẹo để chạy mượt nhất
- Nếu Chrome bật **Memory Saver** và hay cho tab Grok Console "ngủ đông", hãy **chuột phải vào tab Grok TTS → Pin** (ghim tab) hoặc thêm `console.x.ai` vào danh sách luôn giữ hoạt động trong Chrome Settings → Performance.
- Mẫu copy (`<slow>{{en}}</slow>\nNghĩa là: {{vi}}`) được đồng bộ tự động theo đúng cấu hình trong bảng điều khiển trên trang đọc của bạn.
