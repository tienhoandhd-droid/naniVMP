# Kế hoạch công việc để hoàn thành VMP

Đã được người dùng duyệt ngày 03/12/2026: làm kế hoạch tháng và tuần; mục tiêu chung là hoàn thành VMP.

## Hành vi
Mục menu Kế hoạch VMP mở ba góc nhìn Tháng, Tuần, Việc tồn. Chọn tháng 1–12/năm hoặc một ngày trong tuần (thứ Hai đến Chủ nhật). Mọi công việc phải gắn với hạng mục VMP thật; người lập chọn giai đoạn Đề cương/Thẩm định/Báo cáo/Hoàn thành VMP, kết quả cần đạt, ngày xử lý và người thực hiện từ danh bạ. Phụ trách/hỗ trợ VMP gốc được hiển thị riêng; phân công kế hoạch không tự đổi người phụ trách hồ sơ.

Một hạng mục có tối đa một dòng kế hoạch trong mỗi tháng hoặc tuần; có thể có cả kế hoạch tháng và kế hoạch tuần. Kế hoạch tuần cùng hiển thị kế hoạch tháng liên quan để chia nhỏ công việc. Mục tiêu kỳ trước chưa đạt tiếp tục xuất hiện trong việc tồn dù hạn VMP chưa tới. Có danh sách các hạng mục khác chưa hoàn thành để chủ động làm sớm. Ngày xử lý phải nằm trong kỳ; tuần giao tháng vẫn giữ đủ bảy ngày. Việc tồn không giới hạn năm hiện tại: mọi hạng mục active chưa hoàn thành từ kỳ trước, quá hạn VMP hoặc chưa có hạn đều được đưa ra rà soát. Hạng mục đã hoàn thành không còn trong việc tồn nhưng vẫn hiện trong kế hoạch đã lưu. Không xóa hồ sơ kế hoạch: có thể đổi lịch bằng sửa cùng dòng với version guard và lý do.

Tiến độ kế hoạch theo trạng thái/ngày thực tế của giai đoạn VMP đã chọn; tổng mục tiêu hoàn thành VMP theo kết luận VMP chính tắc. Không có nút tự đánh dấu xong độc lập. Giữ hạn VMP gốc và hiển thị rõ kế hoạch xử lý trễ hạn. Bộ lọc người và tìm mã/tên giúp điều phối; số liệu nêu rõ chỉ trong phạm vi được cấp.

## Kiến trúc và quyền
Bảng mới vmp_work_plans, RLS không cấp ghi trực tiếp. Hai RPC mới đọc/lưu, phiên đăng nhập đang hoạt động và quyền hạng mục được kiểm phía server. Màn planning thêm vào vmp_screen_permissions dựa quyền xem progress; admin/qa_manager được lập/sửa kế hoạch, các vai khác chỉ xem phần hạng mục được phép. Người thực hiện phải active trong danh bạ và có quyền xem hạng mục; không nhận tên tự do. Lưu theo unique(period_kind,period_start,plan_item_id), optimistic version và audit_logs có old/new/lý do. Đọc dùng vmp_can_view_item_codes thay vì preview mở rộng dữ liệu; chỉ trả nhân sự có thể phân công khi người gọi được lập kế hoạch. Mở hồ sơ năm trước từ kế hoạch phải tải lại dashboard chính tắc đúng năm và kiểm quyền cập nhật; không dùng Activity rút gọn của kế hoạch để ghi tiến độ. Không đổi bất kỳ tiến độ, lịch VMP gốc, chữ ký hay hồ sơ đã đóng nào.

## Xử lý lỗi và kiểm chứng
RPC không tồn tại/lỗi mạng hiển thị lỗi, không giả lưu local. Chặn double submit; lỗi lưu giữ nội dung; conflict yêu cầu tải lại. Đổi kỳ/tài khoản/phân quyền loại kết quả đọc cũ. Kiểm unit kỳ giao năm, việc tồn năm cũ, loại N/A/cancelled, tiến độ từng giai đoạn; SQL quyền/đọc/ghi/conflict/audit/không đổi VMP; E2E headless lập tháng/tuần/tải lại/lỗi/readonly/mobile. Review độc lập trước phát hành. Chưa có ủy quyền tự sửa dữ liệu VMP gốc hay chạy lại migration cũ.
