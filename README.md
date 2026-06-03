# Lưu web theo chủ đề - V1.0.1

Tiện ích Chrome giúp lưu, phân loại và mở lại các website/tab quan trọng theo từng chủ đề.

## Link tải tiện ích

👉 Tải tại Chrome Web Store:  
https://chromewebstore.google.com/detail/luu-web-theo-chu-de/ID_EXTENSION

# Lưu web theo chủ đề - V1.0.1

**Lưu web theo chủ đề** là Chrome Extension giúp lưu các website quan trọng vào từng chủ đề tự đặt tên, sau đó mở lại nhanh khi cần học tập, làm việc hoặc nghiên cứu.

## Điểm mới trong V1.0.1

- Giữ bố cục popup dễ nhìn như V1.0, đồng thời bổ sung chức năng Workspace/Sync/Backup của V1.0.1.
- Thêm **Workspace**: lưu toàn bộ tab đang mở trong cửa sổ hiện tại thành một workspace để mở lại nhanh.
- Thêm **Chrome Sync** tùy chọn trong trang Tùy chọn.
- Nâng cấp **Backup**: xuất/nhập JSON và backup nội bộ tối đa 5 bản gần nhất.
- Hiển thị rõ trạng thái đang dùng Local hoặc Chrome Sync.

## Tính năng chính

- Lưu website hiện tại vào chủ đề đã có hoặc chủ đề mới.
- Không lưu trùng URL trong cùng một chủ đề.
- Quản lý chủ đề: tạo, đổi tên, xóa.
- Hiển thị favicon, tiêu đề, domain, URL rút gọn và thời gian lưu.
- Ghi chú ngắn cho từng website, có thể sửa sau khi lưu.
- Ghim website quan trọng lên đầu danh sách.
- Mở một website hoặc mở toàn bộ website trong một chủ đề/workspace.
- Tìm kiếm theo tên chủ đề, workspace, tiêu đề website, domain, URL và ghi chú.
- Xuất dữ liệu ra file JSON.
- Nhập dữ liệu từ file JSON có kiểm tra hợp lệ trước khi ghi đè.
- Xóa toàn bộ dữ liệu có xác nhận.
- Backup nội bộ trước khi nhập/xóa/khôi phục dữ liệu.

## Cách cài đặt thủ công bằng Developer Mode

1. Giải nén file ZIP.
2. Mở Chrome và truy cập `chrome://extensions/`.
3. Bật **Developer mode** ở góc phải.
4. Bấm **Load unpacked**.
5. Chọn thư mục `luu-web-theo-chu-de`.
6. Ghim icon extension lên thanh công cụ Chrome để sử dụng nhanh.

## Cách đóng gói ZIP để upload Chrome Web Store

1. Kiểm tra thư mục extension chỉ chứa các file cần thiết:
   - `manifest.json`
   - `popup.html`, `popup.css`, `popup.js`
   - `options.html`, `options.css`, `options.js`
   - `background.js`
   - `icons/`
   - `README.md`
   - `privacy-policy.txt`
2. Không đưa vào ZIP các thư mục/file rác như `.git`, `node_modules`, `__MACOSX`, `.DS_Store`.
3. Nén nguyên thư mục `luu-web-theo-chu-de` thành file ZIP.
4. Upload ZIP trong Chrome Web Store Developer Dashboard.

## Quyền sử dụng

Extension chỉ xin các quyền cần thiết:

- `storage`: lưu dữ liệu chủ đề, website, ghi chú, workspace, cài đặt Sync và backup nội bộ.
- `tabs`: lấy tiêu đề/URL tab hiện tại, lưu workspace từ các tab đang mở và mở lại website đã lưu.

Extension không dùng server backend, không dùng remote code, không quảng cáo, không tracking và không gửi dữ liệu đến máy chủ riêng của nhà phát triển. Khi bật Chrome Sync, dữ liệu được lưu qua cơ chế `chrome.storage.sync` của trình duyệt Chrome.
