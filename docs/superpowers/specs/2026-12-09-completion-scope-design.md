# Hoàn thành VMP theo phạm vi khu vực/dây chuyền

Được user đồng ý qua “bổ sung cho tôi nhé”, tiếp tục 09/12/2026. Bản chính thức a8a3a5e, main, worktree xu-huong-dang-nhap; giữ ba untracked cũ.

## Hành vi đã chốt
Một đề cương dùng chung; mỗi phạm vi có mã ổn định, khu vực, dây chuyền, ngày xong thẩm định/báo cáo/VMP. Chỉ tổng hợp hoàn thành một bước khi mọi phạm vi áp dụng đã có ngày bước đó. Ngày tổng là ngày muộn nhất; chưa đủ thì không có ngày tổng và trạng thái đang thực hiện nếu có bằng chứng làm. Hiện số xong/tổng, không tự gán tiến độ cũ cho các nơi.

Admin/QA manager xác nhận danh sách đầy đủ và lưu lý do khi bật theo dõi cho từng hạng mục. Không tự bật PX-TD-002 hay tự đổi dữ liệu thật. Chỉ hạng mục đã bật mới dùng luật mới. Không tắt/xóa phạm vi đã lưu; trường hợp không áp dụng được quản lý xác nhận kèm lý do riêng. Không có phạm vi áp dụng thì không tính hoàn thành. Hồ sơ thẩm định đã đóng và snapshot bất biến không bị sửa.

## Kiến trúc
Thêm completion_scope JSONB nullable vào vmp_plan_items, cùng row version/mutex hiện có. Một RPC đọc quyền và phạm vi theo mã, một RPC ghi có session, quyền xem và quyền từng trường tương ứng; chỉ quản lý có đủ quyền hậu đề cương được sửa danh sách/loại trừ. JSON strict schema, tối đa 100 nơi; ngày đúng ISO, không tương lai, theo thứ tự đề cương chung → thẩm định → báo cáo → VMP. Trigger trước compute_doc_flags tổng hợp khi phạm vi thay đổi và chặn cập nhật trực tiếp trạng thái/ngày tổng trái phạm vi. Không dùng cờ client để vượt kiểm tra.

RPC save giữ lock Source trước item, expected_version bắt buộc, tái kiểm quyền sau lock. Audit riêng phạm vi với before/after/lý do; update parent cùng giao dịch để báo cáo/dashboard/planning cùng đọc trạng thái tổng. Ghi lỗi phải rollback toàn bộ. Không chỉnh quyền hiện có. Dashboard bổ sung completion_scope vào _raw, không thay bộ lọc quyền; đọc chi tiết cũng qua quyền item hiện có.

## Giao diện
Khối Phạm vi khu vực/dây chuyền trong hộp sửa tiến độ, mỗi nơi một fieldset có nhãn và ba ngày. Hiện xong X/N; dòng không áp dụng giữ hiển thị và lý do. Chưa bật: giải thích và nút khai báo dành cho quản lý. Khi đã bật khóa ba bước tổng ở form cũ; đề cương chung vẫn sửa theo quyền hiện có. Lưu phạm vi riêng, khóa khi form chung đang có nháp, chờ readback rồi reload. Không thay form in hay công thức.

## Kiểm tra và phát hành
RED/GREEN unit cho một/nhiều phạm vi, bỏ qua ngày/cờ xong chung khi chưa đủ, không áp dụng/all-excluded; SQL clone riêng cho schema, ngày, phân quyền, xung đột, audit, bypass và không đổi dữ liệu khi lỗi. Headless cho nhập/lưu/đọc lại và quyền chỉ xem. Typecheck/build và các unit liên quan. Reviewer độc lập kiểm DB và luồng UI. Rollback asset bằng revert; migration additive giữ dữ liệu, không drop column chứa tiến độ. Không production mutation/push/deploy trong bước xây dựng, chuẩn bị gói review rồi xin phép áp dụng nếu chưa có ủy quyền rõ cho đợt này.
