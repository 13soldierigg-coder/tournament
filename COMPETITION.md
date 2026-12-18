# Vận hành giải cầu lông

Xem hướng dẫn thao tác đầy đủ từng bước (tạo giải, VietQR, nhập danh sách Zalo/Excel, chia trình bốc thăm ghép cặp `A ↔ D / B ↔ C`, bốc bảng và chấm điểm) tại [docs/USER_GUIDE.md](docs/USER_GUIDE.md).

## Dùng thử trên máy

Chạy `npm.cmd run dev -- -p 3001` nếu máy chủ chưa chạy. Khi thử, dùng cùng trình duyệt và cùng địa chỉ localhost để các tab đọc chung dữ liệu.

1. [VĐV đăng ký](http://localhost:3001/preview/demo-sai-gon-cup-2027/register) cho phép điền thông tin và gửi biên lai mô phỏng. Bản thử này không ghi hồ sơ, không gửi ảnh và không chuyển tiền.
2. [BTC đối soát](http://localhost:3001/preview/demo-sai-gon-cup-2027/registrations) dùng hồ sơ mẫu riêng. Khi có nhiều ảnh, kiểm tra đúng biên lai mới. Chỉ xác nhận sau khi đối chiếu giao dịch ngân hàng. Ghi lý do nếu từ chối.
3. [Danh sách và bốc thăm](http://localhost:3001/preview/demo-sai-gon-cup-2027/draw?event=md) có sẵn bốn đôi nam được duyệt. Có thể chọn hạt giống liên tiếp từ 1 hoặc bỏ trống. Chọn **Bốc thăm thử**, xem lại từng cặp rồi **Công bố sơ đồ**. Nút **Đặt lại bản thử** xóa lịch, sơ đồ và tỷ số mẫu của giải trong trình duyệt, giữ các quyết định đối soát.
4. Xếp sân và giờ Việt Nam cho từng trận đủ hai bên. Chọn **Lưu lịch**, **Bắt đầu**, sau đó cộng điểm. Trận tự kết thúc khi đủ số ván thắng. Với thể thức vòng bảng kết hợp loại trực tiếp, chọn **Xếp nhánh từ kết quả bảng** sau khi hoàn thành vòng bảng.
5. Mở [kết quả công khai](http://localhost:3001/preview/demo-sai-gon-cup-2027/results?event=md) trong tab khác. Trang tự tải lại dữ liệu khoảng 4 giây một lần khi giải đang diễn ra.
6. Khi mọi nội dung có đội tham dự đều đã hoàn tất, BTC kiểm tra huy chương và chọn **Công bố kết quả giải**. Sau khi xác nhận, kết quả bị khóa.

## Giải dùng Supabase

BTC cần tài khoản đã được cấp quyền tổ chức và hồ sơ tương ứng trong `organizers`. VĐV đăng nhập bằng tài khoản riêng. BTC có thể phân trọng tài bằng email tài khoản đã xác minh và chia sẻ đường dẫn điều hành. Quyền ghi điểm của trọng tài chỉ áp dụng cho sân được phân công.

- Hồ sơ có lệ phí được giữ chỗ 15 phút để gửi biên lai. Đơn miễn phí vẫn cần BTC duyệt. Ảnh biên lai nằm trong bucket riêng `vt-receipts`. Hệ thống chưa kết nối sao kê tự động.
- Trước lần công bố sơ đồ đầu tiên, xử lý hết đơn chờ duyệt, danh sách chờ và các lượt giữ chỗ còn hiệu lực. Mỗi nội dung có người tham gia cần ít nhất hai đội. Lần công bố đầu tiên đóng đăng ký toàn giải. Các nội dung không có đội được bỏ qua.
- Lịch so trùng sân và mã hồ sơ VĐV trong cùng giải. Đồng đội chỉ nhập tên có thể mang các mã khác nhau giữa các nội dung. BTC cần kiểm tra thêm các trường hợp này.
- Đường dẫn quản lý là `/admin/tournaments/{slug}/registrations`, `/admin/tournaments/{slug}/draw` và `/admin/tournaments/{slug}/dispatch`. Trang công khai là `/tournaments/{slug}/results`. Bảng xếp hạng tổng hợp tính từ các giải công khai đã hoàn tất.

## Kiểm thử trên Supabase local riêng

Cần Docker, Supabase CLI và các gói npm của dự án. Các lệnh PowerShell dưới đây chạy tại thư mục dự án. Script dùng địa chỉ 127.0.0.1 cổng 54321, lấy khóa từ CLI local và tạo tài khoản, giải, ảnh mẫu mới ở mỗi lần chạy. Dữ liệu thử được giữ trong volume Docker.

```powershell
if (!(Test-Path .next-dev/vt-integration/supabase/config.toml)) {
  New-Item -ItemType Directory -Force .next-dev/vt-integration | Out-Null
  supabase.cmd init --workdir .next-dev/vt-integration --yes
}
supabase.cmd start --workdir .next-dev/vt-integration -x edge-runtime,imgproxy,realtime,studio,vector
```

Chỉ với **cơ sở dữ liệu trống**, nạp một lần theo thứ tự sau. Dự án đã có schema cần đối chiếu các thay đổi trong từng tệp trên bản sao trước khi nâng cấp. Riêng migration thi đấu phụ thuộc các tệp SQL trước nó.

```powershell
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
foreach ($file in @(
  'sql/schema.sql',
  'sql/rpcs.sql',
  'sql/athlete_checkout.sql',
  'sql/registration_reconciliation.sql',
  'supabase/migrations/20261216064237_vt_competition.sql',
  'sql/manual_entry_management.sql',
  'sql/tiered_pairing_draw.sql',
  'sql/auth_setup.sql'
)) {
  Get-Content -Raw -Encoding utf8 -LiteralPath $file |
    docker exec -i supabase_db_vt-integration psql -X -q -U postgres -v ON_ERROR_STOP=1 -d postgres
  if ($LASTEXITCODE -ne 0) { throw $file }
}
```

Nếu đã nạp dữ liệu, chỉ cần khởi động lại môi trường rồi chạy kiểm thử.

```powershell
node scripts/competition-local.mjs
supabase.cmd stop --workdir .next-dev/vt-integration --project-id vt-integration
```

Script kiểm tra quyền truy cập, duyệt đồng thời, từ chối và gửi lại ảnh, miễn phí, bốc thăm, chuyển vòng, trùng sân, phân công trọng tài, ghi điểm, chặn ghi đè, huy chương và xếp hạng. Đây là kiểm thử API và cơ sở dữ liệu độc lập với cấu hình web trong `.env.local`.
