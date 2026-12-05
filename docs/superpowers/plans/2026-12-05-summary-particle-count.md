# Tổng số chỉ tiêu tiểu phân

Quy tắc đã được người dùng xác nhận: cặp 0,5 µm/5 µm là một chỉ tiêu; đủ cả hai mới hoàn thành. Giữ từng dòng giá trị và kết luận để truy nguyên.

Nguyên nhân: summary-model đã nhóm đúng nhưng nhãn manager-count dùng selected.length, đếm số dòng chi tiết. Sửa nhãn dùng sum.total, không thay tính toán, dữ liệu, quyền hoặc database.

1. RED: E2E fixture 13 dòng chi tiết phải hiện 7 chỉ tiêu/7 phép đo/7 điểm; baseline thực tế hiện 13 kết quả chỉ tiêu.
2. GREEN: đổi một biểu thức nhãn; chạy 24 unit summary, source/built E2E, typecheck, drift, exact production budget.
3. Review độc lập chỉ đọc diff, kiểm tra cặp thiếu/đủ, khác run/system. Commit và phát hành theo ủy quyền hiện có; kiểm CI/artifact.

Không có phụ thuộc database hoặc shared state ngoài summary.js. Primary sửa tuần tự; reviewer không sở hữu file. Rollback: revert commit nhãn nếu cần; không thay dữ liệu hoặc migration.
