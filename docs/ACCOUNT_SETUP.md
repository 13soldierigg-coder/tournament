# VT Badminton · Cấu hình đăng nhập và email

Ứng dụng [badminton.vtone.app](https://badminton.vtone.app) dùng Supabase Auth. Chủ dự án nhập các khóa trực tiếp trong trang quản trị dịch vụ. Không lưu Client Secret, API key, OTP, mã QR hoặc mã dự phòng vào Git, Vercel hay tin nhắn.

## 1. Kiểm tra địa chỉ trả về

Trong [Supabase → Authentication → URL Configuration](https://supabase.com/dashboard/project/dhnqlgypjldssofurzws/auth/url-configuration), đặt **Site URL** là `https://badminton.vtone.app` (không có dấu / ở cuối). Thêm hai dòng riêng trong **Redirect URLs**, rồi lưu.

```text
https://badminton.vtone.app/auth/callback
https://badminton.vtone.app/auth/recovery
```

Đây là đường về website sau đăng nhập và khôi phục. Mẫu email bên dưới dùng Site URL để mở trang xác nhận của ứng dụng. Chỉ giữ các URL anh kiểm soát.

## 2. Thiết lập Resend trước khi yêu cầu xác nhận email

1. Vào [Resend → Domains](https://resend.com/domains), chọn **Add Domain** và nhập `auth.vtone.app`. Tên miền phụ này dành cho thư giao dịch. Hộp thư hỗ trợ vẫn là `admin@vtone.app`.
2. Mở DNS của `vtone.app` tại [Spaceship](https://www.spaceship.com/). Thêm đúng loại, tên, nội dung, độ ưu tiên của từng bản ghi DKIM và SPF mà Resend hiển thị. Nếu DNS tự nối đuôi `vtone.app`, chỉ điền phần đứng trước đuôi đó, chẳng hạn `resend._domainkey.auth` và `send.auth`. Giữ nguyên MX ở tên miền gốc, bản ghi web `badminton` và hộp thư hiện tại. Không bật nhận thư trên Resend. Tắt theo dõi lượt mở và nhấp để bảo toàn liên kết xác thực.
3. Chọn **Verify DNS Records** và chờ **Verified**. Trong [API Keys](https://resend.com/api-keys), chọn **Create API Key → Sending access**, giới hạn cho `auth.vtone.app`. Cất khóa trong trình quản lý mật khẩu.
4. Vào [Supabase → Authentication → Emails](https://supabase.com/dashboard/project/dhnqlgypjldssofurzws/auth/templates) → **SMTP Settings**, bật **Custom SMTP** và lưu các giá trị sau. [Hướng dẫn SMTP của Resend](https://resend.com/docs/send-with-supabase-smtp)

| Trường | Giá trị |
| --- | --- |
| Sender email | `noreply@auth.vtone.app` |
| Sender name | VT Badminton |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | API key vừa tạo, không phải mật khẩu hộp thư |

5. Trong **Emails → Templates**, chọn từng mẫu, thay toàn bộ phần mã HTML bằng nội dung tệp tương ứng và lưu. Giữ nguyên dấu ngoặc của biến mẫu. [Biến trong mẫu email Supabase](https://supabase.com/docs/guides/auth/auth-email-templates)

| Mục trong Supabase | Tiêu đề gợi ý | Mã HTML |
| --- | --- | --- |
| Confirm signup | Xác nhận email VT Badminton | [confirmation.html](auth/confirmation.html) |
| Reset password | Đặt lại mật khẩu VT Badminton | [recovery.html](auth/recovery.html) |
| Magic Link | Mã xác minh VT Badminton | [magic-link.html](auth/magic-link.html) |

6. Dùng [Quên mật khẩu](https://badminton.vtone.app/forgot-password) với tài khoản thử đã đăng ký mà anh kiểm soát. Kiểm tra hộp thư, thư rác và nhật ký Resend. Chỉ bấm nút xác nhận trên web nếu muốn dùng liên kết. Nếu không nhận được, kiểm tra Auth logs, SMTP và giới hạn gửi tại Supabase.
7. Khi đã nhận được thư, vào [Sign In / Providers](https://supabase.com/dashboard/project/dhnqlgypjldssofurzws/auth/providers) và bật **Confirm email**. Kiểm tra Email đang bật, cho phép đăng ký mới, giữ **Secure email change**, đặt mật khẩu tối thiểu 12 ký tự và yêu cầu mật khẩu hiện tại khi đổi nếu có tùy chọn này. Kiểm tra giới hạn gửi trước khi mở đăng ký đông người.
8. Dùng một email ngoài nhóm vừa tạo để thử đăng ký VĐV. Kiểm tra tài khoản chưa xác nhận chưa đăng nhập được, [gửi lại thư](https://badminton.vtone.app/resend-confirmation), mở thư mới nhất và bấm xác nhận. Kiểm tra lại các tài khoản đăng ký trong thời gian Supabase tự xác nhận trước khi xét cấp quyền BTC.

## 3. Kích hoạt quyền duyệt BTC

1. Trong Supabase Authentication → Multi-Factor Authentication, kiểm tra cả **Enroll** và **Verify** cho ứng dụng xác thực TOTP đang bật. Giữ xác thực qua điện thoại tắt nếu không dùng. [Tài liệu TOTP](https://supabase.com/docs/guides/auth/auth-mfa/totp)
2. Sau bước 2 ở trên, [đăng ký VĐV](https://badminton.vtone.app/register/athlete) bằng `admin@vtone.app`, mở thư và xác nhận. Nếu địa chỉ này đã có tài khoản ngoài dự kiến, kiểm tra người sở hữu, các danh tính liên kết và thiết bị trong Supabase trước khi tiếp tục.
3. Tại [Tài khoản của tôi](https://badminton.vtone.app/account) → **Kích hoạt quản trị viên**, bấm **Gửi mã xác minh**. Nhập mã mới nhất nhận trong email. Bước này cần mẫu Magic Link chứa `{{ .Token }}`. [Hướng dẫn OTP email](https://supabase.com/docs/guides/auth/auth-email-passwordless)
4. Dùng Google Authenticator hoặc ứng dụng TOTP tương đương quét QR, nhập mã 6 số. Hoàn tất trong vòng 10 phút kể từ khi xác minh mã email. Nếu cần, yêu cầu mã mới. Sao lưu ứng dụng xác thực an toàn. Quyền duyệt gắn với đúng tài khoản và thiết bị xác thực đã đăng ký. Khi mất thiết bị, nhờ chủ dự án xác minh danh tính và xử lý liên kết trong cơ sở dữ liệu.
5. Đăng xuất rồi đăng nhập lại. Trước khi nhập TOTP không được xem hàng đợi. Sau khi xác thực, mở **Duyệt quyền BTC** trong trang tài khoản. Kiểm tra đơn vị, email và người phụ trách qua kênh độc lập trước khi duyệt. BTC có thể đăng nhập lại để nhận quyền mới. Đổi mật khẩu không thay thế bước TOTP.

## 4. Đăng nhập Google

1. Mở [Google Auth Platform](https://console.cloud.google.com/auth/overview), chọn hoặc tạo dự án. Chọn **Get started** nếu cần. Trong **Branding** đặt tên VT Badminton và chọn địa chỉ hỗ trợ hợp lệ. Thêm `vtone.app` ở Authorized domains nếu được yêu cầu.
2. Trong **Audience** chọn **External**. Khi đang thử nghiệm, thêm địa chỉ Google dùng để thử vào **Test users**. Trong **Data Access**, chỉ yêu cầu `openid`, email và hồ sơ cơ bản.
3. Vào [Clients](https://console.cloud.google.com/auth/clients) → **Create client → Web application**. Điền chính xác hai trường sau rồi chọn **Create**.

| Trường | Giá trị |
| --- | --- |
| Authorized JavaScript origins | `https://badminton.vtone.app` |
| Authorized redirect URIs | `https://dhnqlgypjldssofurzws.supabase.co/auth/v1/callback` |

4. Mở [Supabase → Sign In / Providers → Google](https://supabase.com/dashboard/project/dhnqlgypjldssofurzws/auth/providers), bật Google, dán **Client ID** và **Client Secret**, giữ kiểm tra nonce và lưu. Không cần thêm khóa vào Vercel. [Tích hợp Google với Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
5. Tải lại [Đăng nhập](https://badminton.vtone.app/login) trong cửa sổ riêng tư. Nút Google xuất hiện khi Supabase báo đã bật. Kiểm tra người mới vào trang tài khoản VĐV và không có quyền BTC. Khi sẵn sàng cho người ngoài, vào **Audience → Publish app** và hoàn thành yêu cầu Google hiển thị. Nếu gặp `redirect_uri_mismatch`, so sánh URI trên Google với Callback URL do Supabase cung cấp.

## Kiểm tra cuối

- Không gửi khóa, mã OTP hoặc ảnh QR khi báo lỗi. Chỉ cần tên bước, thời điểm và thông báo đã che thông tin nhạy cảm.
- Nếu dùng mẫu thư mặc định có liên kết PKCE, mở thư trong cùng trình duyệt đã gửi yêu cầu. Với các mẫu của dự án, thao tác xác nhận chỉ chạy khi bấm nút trên website.
- Nếu xác nhận xong mà không thấy tài khoản, kiểm tra Site URL, mẫu thư đã lưu và nhật ký Supabase Auth. Nếu mở liên kết cũ sau khi yêu cầu mã mới, dùng thư mới nhất.
