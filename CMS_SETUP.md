# CMS tin tức SISMA

Cloudflare Workers phục vụ sisma.vn và www.sisma.vn qua Worker late-dust-d735. Cloudflare Workers Builds triển khai từ nhánh main của teamhday/sisma. Binding DB trỏ tới D1 sisma-cms. Các trang và ảnh hiện có tiếp tục được phục vụ từ public.

## Đăng nhập quản trị

Sau khi Worker có mã CMS, mở **Settings → Runtime variables and secrets** của Worker production và thêm hai giá trị loại **Secret**:

- ADMIN_PASSWORD — mật khẩu quản trị dài và riêng biệt.
- ADMIN_SESSION_SECRET — chuỗi ngẫu nhiên riêng, tối thiểu 32 byte.

Lưu cấu hình rồi mở https://sisma.vn/admin/. Có thể tạo danh mục, soạn bài bằng thanh định dạng trực quan, lưu nháp và đăng công khai. Bài cũ viết bằng Markdown vẫn mở được trong trình soạn thảo. Tin mới xuất hiện cùng tin cũ tại /tin-tuc và mỗi bài mới có URL dạng /tin-tuc/ten-bai.

## Ảnh bìa

Trong trang quản trị, chọn ảnh đã có trên website, tải ảnh JPEG/PNG/WebP từ máy hoặc nhập URL HTTPS. Ảnh từ máy được xem trước ngay và được nén khi bấm Lưu bài. Ảnh sau khi nén tối đa 500 KB. Kho ảnh tải lên giới hạn 50 MB và dùng bảng riêng trong D1, thiết lập bằng migrations/0002_cms_cover_images.sql.

Khi thêm hoặc xóa ảnh trực tiếp trong public/Content/Images, chạy `node scripts/build-image-library.mjs` rồi commit cả public/admin/site-images.json để cập nhật trình chọn ảnh.

## Quản trị trang chủ

Trong CMS, mở **Trang chủ** để cập nhật logo, hotline, tin nổi bật, dự án tiêu biểu và chân trang. Các danh sách hỗ trợ thêm, bỏ và đổi thứ tự. Tin nổi bật có thể lấy thông tin từ bài đã đăng. Bấm **Lưu và cập nhật trang chủ** để áp dụng.

Mục **Đối tác dùng chung** dùng một danh sách cho trang Đối tác và các dải logo trên website, kể cả trang chủ. Lối tắt chỉnh mục này có trong **Trang trong menu** khi chọn trang Đối tác.

Thiết lập bảng homepage_settings bằng migrations/0003_homepage_settings.sql. Khi chưa lưu cấu hình hoặc khi không đọc được D1, trang chủ dùng nội dung có sẵn trong public/index.html.

## Trang trong menu

Mở **Trang trong menu** để sửa tiêu đề hiển thị và nội dung của các trang được chọn. Trang Giới thiệu cũng có thể chỉnh thẻ, ảnh và liên kết. Danh sách Dự án lấy từ hồ sơ dự án. Dữ liệu lưu trong site_pages, thiết lập bằng migrations/0004_site_pages.sql. Cấu trúc và liên kết của menu nằm trong giao diện hiện có.

## Dự án

Mở **Dự án** trong CMS để thêm hoặc sửa hồ sơ. Chọn menu con và trạng thái hiển thị. Dự án công khai xuất hiện ở menu mẹ và menu con tương ứng. Dự án mới dùng đường dẫn /du-an/ten-du-an. Sáu dự án cũ có sẵn để chỉnh và giữ đường dẫn cũ. Để trống phần Liên hệ nếu không cần hiển thị.

Mỗi mục mặt bằng có tên và ảnh riêng, thuộc nhóm tầng hoặc căn hộ. Kho ảnh dùng chung hỗ trợ ảnh có sẵn và tải từ máy. Thiết lập bảng dự án bằng migrations/0005_projects.sql.

## Chạy trên máy

Tạo tệp .dev.vars chứa hai secret dùng riêng cho máy local. Chạy các lệnh từ thư mục gốc:

```powershell
npx wrangler d1 migrations apply sisma-cms --local
npx wrangler dev
```

Cấu trúc D1 nằm trong migrations/0001_cms.sql. Database production được khởi tạo một lần từ Cloudflare Dashboard. Migration dùng câu lệnh có thể chạy lại khi cần ghi nhận lịch sử bằng Wrangler.

## Hạn mức

Giữ tài khoản trên Workers Free. Các tệp tĩnh không tính vào hạn mức yêu cầu Worker. Các API và trang tin được tạo từ D1 chịu hạn mức Workers và D1. Ảnh hiện dùng tài nguyên tĩnh hoặc URL HTTPS, không cần Cloudflare R2.
