# Xuất kế hoạch tuần theo bộ lọc

User yêu cầu thực hiện và push main: Excel/PDF đẹp, lọc bộ phận/khu vực, kèm kết quả tuần trước để rà việc trôi. Giữ tuần thứ Hai–CN, thứ Bảy gửi trước.

## Thiết kế
- Bổ sung bộ phận liên quan hạng mục và khu vực bên cạnh nhóm/người/tìm kiếm. Mọi điều kiện kết hợp AND; một hạng mục liên quan nhiều bộ phận khớp một bộ phận là đủ. Có lựa chọn Chưa khai báo; không tự suy diễn QA cho dữ liệu trống.
- Bổ sung metadata từ dashboard có kiểm quyền đã được planningApi đọc theo năm. Chỉ enrich đúng activity id trong planning snapshot và object code tương ứng, không thêm hạng mục từ dashboard; không thay tiến độ nguồn RPC hoặc mở scope. Không database/migration.
- Hai nút Xuất Excel, Xuất PDF chỉ ở tuần. Cùng một payload bất biến tại lúc bấm, đúng bộ lọc cho tuần chọn và tuần trước. Không tự gửi mail.
- Ba phần trình bày: Tổng quan, Kế hoạch tuần, Kết quả tuần trước. Việc cần theo dõi là các hàng tuần trước chưa đạt được tô màu và có cột Theo dõi tiếp, cùng thống kê tổng quan; không nhân đôi công việc thành bảng riêng. Việc chưa đạt + chưa có kế hoạch active cho cùng hạng mục trong tuần chọn được ghi Chưa bố trí tuần này; kiểm trên toàn kế hoạch được phép xem trước khi lọc để không báo trôi sai khi đổi người.
- Excel thật .xlsx: sheet Tổng quan, Kế hoạch tuần, Kết quả tuần trước; hàng tiêu đề/navy, xen kẽ nền, nhấn amber việc cần theo dõi, wrap/chiều cao dòng theo nội dung, freeze/autofilter, cỡ trang ngang, lặp header. Chuỗi thuần không công thức.
- PDF thật tải .pdf: A4 ngang, tiếng Việt Unicode, tiêu đề/khoảng tuần/bộ lọc/thời điểm xuất, thống kê và bảng, header lặp/số trang, wrap và tách hàng dài qua trang không mất nội dung. Tái sử dụng pdf-lib/fontkit đã có trong lazy cloud-pdf thay vì thêm thư viện. WOFF2 hiện có không render được khi embed bằng phiên bản fontkit đã cài (đã thử raster thực tế); ship subset TTF tiếng Việt PDF-only49.888byte và OFL từ Be Vietnam Pro có sẵn.
- Khi rỗng vẫn xuất file có metadata và thông báo Không có công việc. Lỗi tải/generation hiển thị rõ và cho thử lại. Nút busy, không xuất snapshot cũ sau đổi kỳ hoặc unmount/revoke.
- Kết quả tuần trước là tiến độ hiện tại đã lưu tại lúc xuất, không snapshot cuối tuần. Tách mục tiêu, báo cáo, VMP để không gọi hoàn thành VMP chỉ vì hoàn thành giai đoạn.

## Phạm vi và phương án
Chọn xuất trực tiếp file dùng thư viện có sẵn để gửi mail thuận tiện. Native print/Save as PDF cần thao tác thêm và khó đảm bảo file; dịch vụ render server cần quyền/hạ tầng mới. Giữ toàn bộ xuất ở browser và không phát sinh email/DB write. Giữ giao diện/palette VMP; tài liệu dùng navy/teal/amber có chữ trạng thái rõ. Không thay công thức hoặc hồ sơ thẩm định.

## Ngân sách có chủ đích
Bản trước chỉ còn173byte tổngdist; file PDF Unicode cần subsetTTF49.888byte và code xuất mới. Bổ sung96KiB vào tổng cap (6MiB+128KiB), có guard font<=50KiB và code xuất lazy<=12KiB gzip. Không tăng budget CSS/JS đường găng hay tải engine/font trước khi bấm xuất. Không minify/sửa các module không liên quan để che phần tăng của tính năng.
