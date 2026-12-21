# Quyền task và khôi phục từ JSON

Task công ty có `personal: false` và hiện cho mọi tài khoản công ty đã duyệt. Quyền sửa và xóa vẫn theo người tạo, người phụ trách và vai trò quản lý hiện hành. My Task vẫn hiện task công ty được giao, đồng thời chỉ tải task cá nhân do chính tài khoản đó tạo. Task cá nhân không được cộng điểm.

## Phát hành quyền task

Chạy thử trên project test. Cài `google-cloud-firestore` và `requests` cho Python, rồi cấp thông tin xác thực Google Cloud theo IAM cho người vận hành. Chọn project một cách tường minh trong mọi lệnh.

```sh
python firebase/maintenance.py migrate-company-tasks --project PROJECT_ID
python firebase/maintenance.py migrate-company-tasks --project PROJECT_ID --apply
```

Lệnh phân loại những task cũ thiếu trường `personal` theo cách app cũ hiển thị chúng, tức là task công ty. Rà riêng các task cá nhân được tạo trước khi app có trường này, nếu có. Trong cửa sổ phát hành, chạy backfill, triển khai cùng lúc rules và giao diện, rồi chạy lại dry run để phát hiện bản ghi được tạo bởi phiên bản cũ trong lúc chuyển. Không triển khai rules mới riêng trước khi chuẩn bị dữ liệu và giao diện.

## Quyền trang con

Các trang cũ được chuyển sang Public. Trước khi phát hành app và rules mới, chạy lệnh dưới đây trên project test, sau đó dùng cùng quy trình cho production. Lệnh thêm quyền mặc định cho trang cũ, đặt `boardId: null` trên task không thuộc trang con và thay nội dung thông báo cũ có thể tiết lộ tên task khi một trang đổi sang Private. Chạy lại dry run sau khi phát hành để phát hiện bản ghi còn thiếu.

```sh
python firebase/maintenance.py migrate-task-board-access --project PROJECT_ID
python firebase/maintenance.py migrate-task-board-access --project PROJECT_ID --apply
```

Trang Public mở cho tài khoản công ty đã duyệt. Trang Private chỉ cấp quyền thao tác task và bình luận cho UID nằm trong danh sách thành viên. CEO, Admin và Account có quyền chỉnh danh sách và trạng thái trang kể cả khi họ chưa được cấp quyền xem task. Task Private được mở trực tiếp trong trang con và không xuất hiện trong danh sách chung hoặc thông báo đến hạn trên Dashboard.

## Xóa tài khoản và giữ dữ liệu 90 ngày

Nút xóa tài khoản thu hồi quyền truy cập ngay và ghi `archivedAt`. Công cụ dọn dẹp dùng timestamp này, hoặc `updatedAt` với tài khoản đã lưu trữ bằng phiên bản cũ. Nó dọn task cá nhân còn hoạt động hoặc nằm trong kho lưu, bình luận liên kết và bản ghi điểm cũ nếu có. Task công ty được giữ lại.

```sh
python firebase/maintenance.py purge-private-tasks --project PROJECT_ID
python firebase/maintenance.py purge-private-tasks --project PROJECT_ID --apply
```

Sau khi kiểm tra trên project test, chạy lệnh apply mỗi ngày bằng lịch có danh tính dịch vụ và quyền IAM phù hợp. Lịch chưa được kích hoạt. Với lịch hằng ngày, việc dọn diễn ra trong lần chạy đầu tiên sau khi đủ 90 ngày.

## Xuất và nhập dữ liệu nghiệp vụ

CEO có thể tải JSON ở HR và Finance. Mỗi file giữ ID tài liệu, liên kết và kiểu dữ liệu Firestore. File chứa dữ liệu nhạy cảm, nên lưu ở nơi công ty kiểm soát quyền truy cập. Các collection được đọc riêng khi xuất, vì vậy nên xuất khi team đã tạm dừng ghi nếu cần số liệu nhất quán giữa các bảng. File này không bao gồm Firebase Auth, tệp Storage hay toàn bộ ứng dụng.

```sh
python firebase/maintenance.py import-json --project TEST_PROJECT_ID --file PATH_TO_EXPORT
python firebase/maintenance.py import-json --project TEST_PROJECT_ID --file PATH_TO_EXPORT --apply
```

Mặc định lệnh chỉ tạo bản ghi mới. Nếu một đợt có ID trùng, giao dịch đó bị từ chối. Mỗi đợt ghi tối đa 200 tài liệu. Các đợt đã xác nhận vẫn được giữ nếu lần nhập dừng giữa chừng, nên kiểm tra số bản ghi đã ghi và dự án đích trước khi chạy tiếp. Chỉ chọn `--overwrite` sau khi đã xem dữ liệu khác biệt và xuất thêm một bản hiện trạng.
