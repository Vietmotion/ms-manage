# Lưu trữ bản ghi đã xóa

Xóa task, hồ sơ nhân sự, khoản thu, khoản chi, hợp đồng outsource và các bản ghi nghiệp vụ tương ứng sẽ lưu bản gốc tại `deletedRecords/{collection}/records/{id}`. Firestore kiểm tra bản sao có khớp dữ liệu gốc và được ghi trong cùng giao dịch xóa. Xóa dự án giữ mã job và các giao dịch liên quan, đồng thời lưu trạng thái job trước khi chuyển sang lưu trữ.

Bản lưu bao gồm dữ liệu gốc, thời điểm xóa và UID của người thực hiện. Chỉ CEO có quyền đọc qua app rules. Người vận hành có quyền IAM phù hợp có thể phục hồi bằng công cụ quản trị. Khôi phục vào môi trường riêng để đối chiếu trước, rồi ghi lại đúng collection và ID gốc trong giao dịch quản trị. Kiểm tra bản ghi hiện tại trước khi ghi đè và xử lý hồ sơ nhân sự cùng bản ghi lương nếu có. Với task, kiểm tra các bình luận còn liên kết theo ID. Sau khi phục hồi thành công, xử lý bản lưu tương ứng để lần xóa tiếp theo có thể tạo bản lưu mới.

Chưa đặt lịch xóa vĩnh viễn. Khi triển khai thùng rác có tìm kiếm và khôi phục, có thể dùng mốc khởi đầu 90 ngày kể từ lần xóa hoặc lần tương tác gần nhất, tùy mốc nào mới hơn. Chỉ gia hạn khi bản ghi được tìm thấy, mở hoặc sửa trong công cụ quản lý thùng rác. Không áp dụng tự động cho hồ sơ nhân sự, lương hay tài chính trước khi chốt thời hạn lưu. Kho lưu bản ghi đã xóa vẫn cần được đưa vào quy trình backup và thử restore.
