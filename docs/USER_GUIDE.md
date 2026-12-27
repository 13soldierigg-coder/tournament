# Hướng Dẫn Sử Dụng Hệ Thống Tổ Chức Giải Cầu Lông

Tài liệu này hướng dẫn chi tiết toàn bộ quy trình vận hành thực tế trên nền tảng **VT Badminton**, dành cho **Ban Tổ Chức (BTC)**, **Vận Động Viên (VĐV)**, **Trọng Tài Sân** và **Quản Trị Kỹ Thuật** — từ lúc tạo giải, tiếp nhận đăng ký/nhập danh sách, **chia trình – bốc thăm ghép cặp (`A ↔ D, B ↔ C`)**, đến bốc thăm bảng đấu, điều phối sân, chấm điểm trực tiếp và công bố huy chương.

> [!TIP]
> Nếu bạn muốn thử toàn bộ thao tác trước mà không ảnh hưởng dữ liệu thật, hãy dùng bộ đường dẫn **Bản xem thử cục bộ** (`http://localhost:3001/preview/demo-sai-gon-cup-2027/...`). Dữ liệu bản thử chỉ lưu tạm trong `localStorage` của trình duyệt.

---

## 1. Phân Quyền Vai Trò & Bản Đồ Đường Dẫn

### 1.1. Các vai trò trong hệ thống

| Vai trò                       | Quyền thao tác chính                                                                                                                                    | Trang đăng nhập / khởi tạo                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Chủ giải (Organizer)**      | Tạo/sửa giải của mình, quản lý đăng ký & đối soát VietQR, thêm VĐV thủ công, chia trình ghép cặp, bốc thăm, xếp sân, phân trọng tài và công bố kết quả. | `/login` hoặc đăng ký mới tại `/register/organizer` _(cần hồ sơ trong bảng `organizers`)_ |
| **Quản trị hệ thống (Admin)** | Toàn quyền hỗ trợ quản trị và đối soát trên các giải đấu (`app_metadata.role = 'admin'`).                                                               | `/login`                                                                                  |
| **Vận động viên (Athlete)**   | Xem chi tiết giải, tự đăng ký online, lấy mã VietQR giữ chỗ 15 phút, tải ảnh biên lai thanh toán và theo dõi trạng thái hồ sơ.                          | `/login`                                                                                  |
| **Trọng tài sân (Referee)**   | Bấm **Bắt đầu**, chấm điểm `+1` / hoàn tác `-1` trực tiếp trên **đúng sân** được BTC cấp **Mã PIN sân** (hoặc gán bằng email đã xác minh).              | `/login` → tab **PIN Sân Trọng Tài** _(hoặc `/tournaments/{slug}/court/{sân}`)_           |
| **Khán giả / Cổ động viên**   | Xem danh sách VĐV, lịch thi đấu, tỷ số trực tiếp, bảng xếp hạng tổng hợp mà không cần đăng nhập.                                                        | `/`, `/tournaments/{slug}`, `/rankings`, `/scoreboard`                                    |

> [!NOTE]
> Giao diện chỉ hiển thị nút **Tạo giải** và **Quản lý giải** đối với tài khoản có quyền **Chủ giải (`organizer`)** hoặc **Quản trị viên (`admin`)**. Tài khoản VĐV thông thường khi truy cập các trang quản trị sẽ được chuyển hướng an toàn về trang chủ hoặc trang thông báo giới hạn quyền.

### 1.2. Bản đồ đường dẫn nhanh

| Mục đích                                | Giải thật (Supabase)                                             | Bản thử cục bộ (Local Preview)                             |
| --------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------- |
| Quản lý danh sách giải của BTC          | `/admin/tournaments`                                             | —                                                          |
| Tạo giải đấu mới (4 bước)               | `/admin/tournaments/create`                                      | —                                                          |
| Chỉnh sửa thông tin & nội dung giải     | `/admin/tournaments/create?edit={slug}`                          | —                                                          |
| Đối soát biên lai & hồ sơ đăng ký       | `/admin/tournaments/{slug}/registrations`                        | `/preview/demo-sai-gon-cup-2027/registrations`             |
| Mở thẳng khung **Thêm VĐV thủ công**    | `/admin/tournaments/{slug}/registrations?add=1`                  | `/preview/demo-sai-gon-cup-2027/registrations?add=1`       |
| Mở thẳng tab **Chia trình & Ghép cặp**  | `/admin/tournaments/{slug}/registrations?tab=pairing`            | `/preview/demo-sai-gon-cup-2027/registrations?tab=pairing` |
| Bốc thăm chia bảng / nhánh & Xếp lịch   | `/admin/tournaments/{slug}/draw`                                 | `/preview/demo-sai-gon-cup-2027/draw`                      |
| Điều phối sân & Trọng tài (BTC / Email) | `/admin/tournaments/{slug}/dispatch`                             | —                                                          |
| Bảng chấm điểm Trọng tài sân (PIN)      | `/tournaments/{slug}/court/{sân}`                                | `/preview/demo-sai-gon-cup-2027/court/{sân}`               |
| Trang thông tin & đăng ký cho VĐV       | `/tournaments/{slug}` và `/tournaments/{slug}/register`          | `/preview/demo-sai-gon-cup-2027` và `/register`            |
| Kết quả trực tiếp & BXH câu lạc bộ      | `/tournaments/{slug}/results` và `/rankings`                     | `/preview/demo-sai-gon-cup-2027/results`                   |
| Lịch sân & Sơ đồ cho VĐV xem ngay       | `/tournaments/{slug}` → tab **Lịch & tỷ số** _(hoặc `/results`)_ | `/preview/demo-sai-gon-cup-2027` → tab **Lịch & tỷ số**    |

---

## 2. Quy Trình Tổng Thể Vận Hành Một Giải Đấu

```mermaid
flowchart LR
    S1["1. Tạo giải & Cấu hình<br/>(VietQR, Nội dung, Luật điểm)"] --> S2["2. Tiếp nhận VĐV<br/>(VĐV tự ĐK + Đối soát VietQR<br/>hoặc BTC thêm tay / dán Zalo)"]
    S2 --> S3{"Nội dung Đôi<br/>dùng chế độ nào?"}
    S3 -->|"Đôi cố định"| S5["4. Bốc thăm chia bảng / nhánh<br/>(Hạt giống, Xếp sân & giờ)"]
    S3 -->|"Chia trình ghép cặp"| S4["3. Phân giỏ A/B/C/D<br/>& Quay ghép đôi<br/>(Chốt sang danh sách đội)"]
    S4 --> S5
    S5 --> S6["5. Trọng tài chấm điểm<br/>& Công bố huy chương"]
```

---

## 3. Tạo & Cấu Hình Giải Đấu

Truy cập **Tạo giải** (`/admin/tournaments/create`). Biểu mẫu gồm **4 bước** rõ ràng:

1. **Bước 1 — Thông tin chung & VietQR**:
   - Điền **Tên giải đấu**, **Đơn vị tổ chức**, **Địa điểm**, **Ngày bắt đầu / kết thúc** _(giải mới cần từ hôm nay trở đi)_, **Số lượng sân thi đấu** _(dùng để giới hạn số sân khi xếp lịch và gán trọng tài)_, **Giải thưởng chung** và **Thông tin liên hệ**.
   - **Cấu hình ngân hàng VietQR**: Chọn ngân hàng hỗ trợ (`MB`, `VCB`, `TCB`, `BIDV`…), nhập **Số tài khoản** và **Tên chủ tài khoản** thật của BTC.

   > [!IMPORTANT]
   > Không để trống tài khoản ngân hàng hoặc dùng số tài khoản mẫu `0988889999` cho giải có thu lệ phí (`entry_fee > 0`), nếu không cổng đăng ký sẽ chặn thanh toán (`MISSING_BANK`) để tránh VĐV chuyển nhầm tiền.

2. **Bước 2 — Nội dung thi đấu & Hình thức lập đôi**:
   - Tạo một hoặc nhiều nội dung: **Đơn Nam (`MS`)**, **Đơn Nữ (`WS`)**, **Đôi Nam (`MD`)**, **Đôi Nữ (`WD`)**, **Đôi Nam Nữ (`XD`)**.
   - Chọn thể thức cho từng nội dung:
     - **Vòng bảng → Loại trực tiếp (`group_knockout`)**: chọn số bảng (`2–8`), số đội vào vòng trong (`1` hoặc `2`) và quy tắc xét đội nhì (`Nhất bảng + Nhì tốt nhất`, `Lấy hết Nhì bảng`, hoặc `Chỉ Nhất bảng`).
     - **Loại trực tiếp (`knockout`)**.
     - **Vòng tròn (`round_robin`)**.
   - **Hình thức lập đôi** _(hiển thị với các nội dung Đôi `MD`, `WD`, `XD`)_:
     - **Đăng ký theo đôi cố định (1 đơn = 1 cặp)**: VĐV đăng ký sẵn đồng đội và đóng lệ phí cho cả đôi.
     - **Chia trình – Bốc thăm ghép cặp (Đăng ký cá nhân)**: Mỗi VĐV đăng ký lẻ và đóng lệ phí theo đầu người; hệ thống tự nhân đôi giới hạn tiếp nhận (`2 × max_entries` VĐV) và để BTC phân giỏ trình độ rồi bốc thăm ghép đôi trước khi chia bảng.
     - Khi bật chế độ chia trình, chọn sẵn **Quy tắc chia bậc ghép cặp** (`4 bậc: A ↔ D, B ↔ C`, `3 bậc: A ↔ C, B ↔ B`, `2 bậc: A ↔ B`, `1 giỏ ngẫu nhiên` hoặc bộ quy tắc **Nam – Nữ** tương ứng cho `XD`).

3. **Bước 3 — Luật tính điểm**:
   - Hỗ trợ đặt luật tính điểm **riêng biệt cho Vòng bảng và Vòng loại trực tiếp**, bao gồm cả các gói chuẩn (`31 điểm Sudden Death`, `21 điểm Sudden Death`, `3 ván 15 điểm`, `BWF 21 điểm – trần 30`) lẫn **Tự Tùy Chỉnh (Custom)** riêng cho từng vòng (số ván, điểm chuẩn, điểm trần, bật/tắt chạm thắng luôn). Khi mở **Chỉnh sửa giải**, các thông số tùy chỉnh của cả hai vòng được tự động khôi phục nguyên vẹn.

4. **Bước 4 — Quy tắc bốc thăm bảng/nhánh**:
   - Bật/tắt **Tách VĐV/đôi cùng CLB** ở vòng bảng hoặc vòng 1 loại trực tiếp và **Bảo vệ hạt giống chuẩn BWF**.

Sau khi bấm **Lưu & Khởi tạo giải đấu**, banner thành công cung cấp lối tắt mở ngay **Xem trang giải đấu**, **Đến cổng đăng ký & VietQR**, **Quản lý đăng ký & Đối soát**, **Thêm VĐV thủ công** (`?add=1`), và **Bốc thăm & Chia bảng**.

---

## 4. Tiếp Nhận Đăng Ký, Thêm VĐV Thủ Công & Đối Soát Thanh Toán

### 4.1. Luồng VĐV tự đăng ký online (`/tournaments/{slug}/register`)

1. VĐV đăng nhập và chọn **Nội dung thi đấu** (hệ thống ghi rõ `mỗi đôi` đối với đôi cố định, hoặc `mỗi VĐV` đối với đơn và đôi chia trình ghép cặp).
2. Điền thông tin cá nhân (`Họ tên`, `Số điện thoại` định dạng Việt Nam `0xxxxxxxxx` hoặc `+84xxxxxxxxx`, `Câu lạc bộ`, và `Họ tên đồng đội` nếu là nội dung đôi cố định).
3. Với nội dung có phí (`entry_fee > 0`), hệ thống **giữ chỗ trong 15 phút**, sinh mã đối soát riêng dạng `VT...` và hiển thị mã **VietQR** đúng số tiền, nội dung chuyển khoản.
4. VĐV chuyển khoản xong thì tải **ảnh biên lai** (`JPG`, `PNG`, `WebP`, tối đa `5 MB`). Ảnh được lưu vào bucket riêng tư `vt-receipts` (chỉ VĐV đó và chủ giải/admin quản lý giải xem được).
5. **Nguyên tắc an toàn**: Tải biên lai xong hồ sơ chuyển sang trạng thái **Chờ đối soát**, **tuyệt đối chưa đánh dấu Đã thanh toán** cho tới khi BTC kiểm tra tiền về và xác nhận thủ công. Nếu ảnh mờ hoặc sai tiền bị BTC từ chối, VĐV xem lý do từ chối trên chính trang đăng ký và tải lại ảnh mới giữ nguyên mã cũ (không chuyển tiền lại).

### 4.2. Luồng BTC đối soát hồ sơ & biên lai (`/admin/tournaments/{slug}/registrations`)

Trên tab **Hồ sơ & Đối soát**, BTC có thể:

- Theo dõi 3 thẻ thống kê trực tiếp: **Số lượng hồ sơ**, **Biên lai cần đối soát**, **Tổng tiền chờ xác nhận** _(và số tiền đã xác nhận)_.
- Tìm kiếm theo tên VĐV, đồng đội, số điện thoại, CLB, mã đối soát (`VT...` / `MAN...`), lọc theo từng nội dung và theo 6 nhóm trạng thái:
  - **Tất cả**, **Cần đối soát**, **Đã thanh toán**, **Miễn phí**, **Chưa gửi biên lai**, **Đã từ chối**.
- Với hồ sơ **Cần đối soát**:
  1. Bấm **Xem biên lai** để mở ảnh biên lai qua **signed URL tạm thời hiệu lực 60 giây** (nếu VĐV gửi lại nhiều lần, có tab chuyển từng lần ảnh).
  2. Kiểm tra đối chiếu số tiền và mã chuyển khoản trong sao kê ngân hàng thực tế của BTC.
  3. Bấm **Xác nhận tiền về** (hoặc **Duyệt đăng ký** với nội dung miễn phí): hệ thống khóa dòng nội dung & hồ sơ, đánh dấu `paid`/`waived` + `approved` trong cùng giao dịch. Với đôi cố định và nội dung đơn, đội/VĐV tự động được tạo ở `tournament_entries`. Với nội dung **Chia trình ghép cặp**, VĐV vào danh sách chờ phân giỏ ở tab **Chia trình & Ghép cặp**.
  4. Bấm **Từ chối**: chọn mẫu lý do nhanh hoặc tự nhập (tối thiểu 4 ký tự) để VĐV nắm hướng xử lý.
- **Sửa & Xóa VĐV đã đăng ký** _(có trên cả tab Hồ sơ & Đối soát và tab Chia trình & Ghép cặp)_:
  - Bấm **Sửa** trên dòng bất kỳ để chỉnh họ tên VĐV (hoặc cả hai VĐV nếu là đôi cố định), câu lạc bộ, số điện thoại, ghi chú BTC, hạng trình (`A/B/C/D`, `Nam/Nữ`) hoặc chuyển nội dung thi đấu (khi nội dung chưa bốc thăm bảng và VĐV chưa chốt cặp). Nếu VĐV đã có cặp hoặc đã đưa vào danh sách thi đấu, tên và CLB được tự động đồng bộ sang `tournament_entries`.
  - Bấm **Xóa** rồi xác nhận để gỡ hồ sơ và đội thi đấu tương ứng. Với VĐV đã chốt thành đôi trong **Chia trình & Ghép cặp** (khi chưa bốc thăm bảng), hệ thống tự động tách cặp đó để người đánh cặp còn lại quay về danh sách chờ ghép an toàn. Khi nội dung đã bốc thăm chia bảng/nhánh đấu, thao tác xóa VĐV đang thi đấu được khóa (`DRAW_LOCKED`) để bảo toàn sơ đồ trận.
- Bấm **Tải CSV** ở góc trên phải để xuất toàn bộ bảng đang lọc ra tệp Excel/CSV (`UTF-8 BOM`).

### 4.3. Thêm VĐV / Đội thủ công & Dán hàng loạt từ Zalo / Excel (`?add=1`)

Với các giải nội bộ CLB, khách mời hoặc danh sách thu tiền mặt gửi qua tin nhắn Zalo/file Excel, BTC không cần bắt VĐV tải biên lai:

- Mở từ nút **Thêm VĐV** trên thẻ giải ở `/admin/tournaments`, từ banner tạo giải, hoặc bấm **Thêm VĐV / Đội** ở góc trên trang `/admin/tournaments/{slug}/registrations`.
- Có 3 mức **Trạng thái duyệt & lệ phí** cho cả nhập lẻ và nhập hàng loạt:
  1. **Đã thu lệ phí (tiền mặt / CK) — Duyệt ngay**: ghi nhận đã thu tiền và duyệt thẳng vào giải.
  2. **Miễn lệ phí / Khách mời — Duyệt ngay**: duyệt thẳng với `payment_status = 'waived'`.
  3. **Chờ thu lệ phí — Duyệt sau**: tạo hồ sơ `pending` mang mã `MAN...` để BTC bấm **Xác nhận đã thu**, **Miễn phí** hoặc **Từ chối** sau trên bảng chính.

#### Mẫu dán nhanh trong tab **Dán danh sách (Excel / Zalo)**

Hệ thống tự bỏ số thứ tự đầu dòng (`1.`, `2)`, `-`), tự tách số điện thoại Việt Nam và câu lạc bộ trong ngoặc đơn `(...)`. Có thể điền **CLB mặc định** cho những dòng không ghi tên CLB.

**Trường hợp A — Nội dung Đơn (`MS`, `WS`)** _(mỗi dòng 1 VĐV)_:

```text
1. Đặng Linh Chi - CLB Hoàn Kiếm - 0933445566
Nguyễn Hải Yến	CLB Thanh Xuân	0911223344
Trần Thu Hà (CLB Cầu Giấy)
```

**Trường hợp B — Nội dung Đôi cố định (`MD`, `WD`, `XD`)** _(ngăn cách 2 VĐV bằng `/`, `+`, `&` hoặc cột Tab từ Excel)_:

```text
1. Nguyễn Minh / Trần Hoàng - CLB Sao Mai - 0901234567
2. Lê Sơn + Gia Bảo (CLB Đống Đa)
Vũ Tuấn	Phạm Nam	CLB Cầu Giấy	0987654321
```

**Trường hợp C — Nội dung Đôi Chia trình – Bốc thăm ghép cặp** _(mỗi dòng 1 VĐV cá nhân kèm hạng trình ở cột riêng hoặc từ khóa `Trình ...`)_:

```text
1. Nguyễn Văn Hùng | A | CLB VT | 0901234567
2. Hoàng Văn A | D | CLB Sao Mai
Lê Quốc Hùng	Trình B	CLB Cầu Giấy
Phạm Thị Lan (Nữ C)
```

> [!NOTE]
> Hệ thống chỉ nhận dạng mã trình (`A/B/C/D`, `MA/MB/MC/MD`, `FA/FB/FC/FD`, `Nam A`…`Nữ D`) khi nằm ở cột phân tách riêng (sau `Tab`, `|`, `;`, `,`, `-`) hoặc đi sau từ khóa `Trình / Hạng / Nhóm / Giỏ / Bậc`. Tên VĐV kết thúc bằng chữ cái như `Hoàng Văn A` hay `Trần Thị B` được giữ nguyên vẹn, không bị cắt nhầm.

---

## 5. Chia Trình & Bốc Thăm Ghép Cặp (`?tab=pairing`)

Đây là phân hệ chuyên dụng cho các giải nội bộ/giao lưu muốn cân bằng trình độ giữa các cặp trước khi chia bảng.

### 5.1. Các quy tắc chia bậc đối xứng được hỗ trợ

| Nhóm nội dung                                    | Tên quy tắc                             | Quy ước ghép đôi                                               | Điểm tổng trình chuẩn               | Điều kiện cân bằng quân số                                     |
| ------------------------------------------------ | --------------------------------------- | -------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------- |
| **Đôi Nam / Đôi Nữ** _(hoặc XD không phân giới)_ | **4 bậc đối xứng (`4_tier`)**           | `A ↔ D` và `B ↔ C`                                             | `A=4, B=3, C=2, D=1` → **Tổng = 5** | Số VĐV giỏ `A = D`, số VĐV giỏ `B = C`                         |
|                                                  | **3 bậc đối xứng (`3_tier`)**           | `A ↔ C` và `B ↔ B`                                             | `A=3, B=2, C=1` → **Tổng = 4**      | Số VĐV giỏ `A = C`, giỏ `B` có số lượng **chẵn**               |
|                                                  | **2 bậc (`2_tier`)**                    | `A ↔ B`                                                        | `A=2, B=1` → **Tổng = 3**           | Số VĐV giỏ `A = B`                                             |
|                                                  | **1 giỏ ngẫu nhiên (`1_pool`)**         | `A ↔ A`                                                        | Không phân biệt                     | Tổng số VĐV **chẵn**                                           |
| **Đôi Nam Nữ (`XD`)**                            | **Nam Nữ 4 bậc (`xd_4_tier`)**          | `Nam A ↔ Nữ D`, `Nam B ↔ Nữ C`, `Nam C ↔ Nữ B`, `Nam D ↔ Nữ A` | **Tổng = 5**                        | `Nam A = Nữ D`, `Nam B = Nữ C`, `Nam C = Nữ B`, `Nam D = Nữ A` |
|                                                  | **Nam Nữ 3 bậc (`xd_3_tier`)**          | `Nam A ↔ Nữ C`, `Nam B ↔ Nữ B`, `Nam C ↔ Nữ A`                 | **Tổng = 4**                        | `Nam A = Nữ C`, `Nam B = Nữ B`, `Nam C = Nữ A`                 |
|                                                  | **Nam Nữ 2 bậc (`xd_2_tier`)**          | `Nam A ↔ Nữ B`, `Nam B ↔ Nữ A`                                 | **Tổng = 3**                        | `Nam A = Nữ B`, `Nam B = Nữ A`                                 |
|                                                  | **Nam Nữ theo giới tính (`xd_gender`)** | `Nam ↔ Nữ` ngẫu nhiên                                          | Không phân bậc                      | Số VĐV `Nam = Nữ`                                              |

> [!TIP]
> Với quy tắc **4 bậc (`A ↔ D, B ↔ C`)**, 4 giỏ không cần đều nhau hết — phù hợp thực tế phân bố hình chuông ở CLB (nhóm trình tầm trung `B/C` đông hơn nhóm rất mạnh `A` và mới chơi `D`). Ví dụ `4 A + 4 D` và `10 B + 10 C` vẫn tạo ra trọn vẹn **14 đôi cân trình (tổng = 5)**!

### 5.2. Các bước thao tác ghép cặp cho BTC

1. Mở `/admin/tournaments/{slug}/registrations` → chuyển sang tab **Chia trình & Ghép cặp** _(hoặc bấm **Chia trình & Ghép cặp** ngay từ trang Bốc thăm)_.
2. **Chọn nội dung đánh đôi** và **Quy tắc ghép bậc trình** (`4 bậc: A ↔ D, B ↔ C`…). Nếu nội dung đang ở chế độ đôi cố định, bấm **Bật chế độ chia trình ghép cặp** _(lưu ý: chỉ bật được khi chưa có đôi cố định nào trong `tournament_entries` và chưa bốc thăm bảng)_.
3. **Phân trình từng VĐV & Cân bằng giỏ**:
   - Khung **Phân trình & Cân bằng giỏ VĐV** mặc định hiển thị dạng **Bảng cặp giỏ** xếp song song từng cặp đối ứng (`Nam A ↔ Nữ D`, `Nam B ↔ Nữ C` hoặc `A ↔ D`, `B ↔ C`…) kèm chỉ số cân bằng quân số ngay trên tiêu đề từng khối. VĐV chưa xếp trình nằm ở khung **Chưa phân trình** phía trên để gán nhanh và tự chạy vào đúng cột giỏ.
   - Trên từng dòng VĐV đã phân giỏ, có thể bấm 1 chạm để đổi hạng trình (`A / B / C / D`) hoặc đổi giới tính (`Nam` / `Nữ` với nội dung `XD`), hoặc dùng các nút gọn **Ghép cứng**, **Sửa**, **Xóa**.
   - Nếu cần rà toàn bộ hoặc lọc riêng từng giỏ, bấm chuyển sang chế độ **Danh sách** _(hỗ trợ sắp xếp **Theo trình** theo từng nhóm giỏ hoặc **Tên A–Z**, kèm 2 cụm `Nam [ A B C D ]` / `Nữ [ A B C D ]`)_. Nếu lệch 1–2 người, BTC có thể nâng/hạ VĐV ranh giới cho cân giỏ, hoặc bật tùy chọn **Cho phép ghép vớt bậc kế cận khi các giỏ lệch quân số** _(hệ thống ưu tiên bốc hết các cặp chuẩn trước rồi mới ghép phần dư sao cho tổng trình gần chuẩn nhất, kèm nhãn cảnh báo độ lệch bậc; riêng quy tắc `XD` Nam–Nữ sẽ không bao giờ ghép đồng giới Nam–Nam hoặc Nữ–Nữ)_.
4. **Tùy chọn nâng cao trước khi quay**:
   - **Ưu tiên tránh ghép 2 VĐV cùng CLB**: dùng cho giải giao lưu liên CLB để tách đồng hương khi quay cùng giỏ.
   - **Ghép cứng (Pin pair)**: bấm **Ghép cứng** ở VĐV thứ nhất rồi bấm **Ghép với người này** ở VĐV thứ hai để khóa cứng 1–2 cặp đặc cách trước khi hệ thống quay phần còn lại.
5. **Quay ghép cặp, Hoán đổi tay & Chốt danh sách đôi**:
   - Bấm **Bốc thăm ghép cặp** _(hoặc **Bốc lại ngẫu nhiên**)_ để xem bảng cặp dự kiến kèm nhãn (`Chuẩn · A + D (Bậc 5)`, `Cố định`, `Ghép vớt`, `Cùng CLB`).
   - Nếu cần chỉnh trực tiếp khi họp kỹ thuật, bấm vào tên **VĐV thứ nhất** rồi bấm vào tên **VĐV thứ hai** (hoặc VĐV đang nằm ở khung _Chưa ghép_) để **Hoán đổi vị trí** ngay tại chỗ (hiển thị nhãn `Đã đổi tay`).
   - Khi hài lòng, bấm **Chốt X đôi vào giải**: RPC `commit_tiered_pairs` lưu đồng loạt các cặp chính thức vào `tournament_entries` & `tournament_entry_members` rồi bấm **Sang Bốc thăm chia bảng**. _(Trước lúc chốt đôi, các VĐV đã duyệt trong nội dung chia trình vẫn hiển thị công khai trên tab **VĐV** của trang chi tiết giải kèm trạng thái **Chờ ghép cặp** và không lộ SĐT hay bậc trình nội bộ; riêng nội dung **Đôi Nam - Nữ (`XD`)** tự tách rõ thành 2 cột **VĐV Nam** và **VĐV Nữ**. Ngay khi BTC chốt đôi, danh sách tự chuyển sang tên cặp chính thức)_.
   - Nếu trước lúc bốc bảng phát hiện có VĐV xin rút hoặc đổi người, BTC bấm **Mở khóa để ghép lại** _(bị khóa tự động ngay khi nội dung đã bốc thăm bảng/nhánh đấu)_.

---

## 6. Bốc Thăm Bảng Đấu, Điều Phối Sân, Trọng Tài & Kết Quả

Sau khi chốt danh sách VĐV/đôi, mở `/admin/tournaments/{slug}/draw`:

1. **Điều kiện trước lần công bố sơ đồ đầu tiên**:
   - Không còn hồ sơ ở trạng thái chờ duyệt (`pending` còn hiệu lực) hoặc danh sách chờ (`waitlisted`).
   - Mọi nội dung có đội tham dự phải có ít nhất **2 đội**. _(Nếu nội dung chia trình chưa chốt đôi, trang sẽ nhắc mở mục **Chia trình & Ghép cặp** trước)_.
   - Lần công bố sơ đồ đầu tiên tự động chuyển giải sang `registration_closed` (đóng nhận đăng ký mới).
2. **Xếp hạt giống & Bốc thăm thử**:
   - Gán số **Hạt giống** liên tiếp từ `1` (hoặc để `Không xếp`).
   - Với thể thức `Vòng bảng → Loại trực tiếp`, chỉnh **Số bảng** phù hợp → bấm **Bốc thăm thử** → kiểm tra cặp đấu dự kiến → bấm **Công bố sơ đồ**.
3. **Phân công trọng tài & Mã PIN sân (không cần trọng tài tạo tài khoản email)**:
   - Mở khối **Phân công trọng tài & Mã PIN sân** trên đầu trang `/draw` _(hoặc `/dispatch`)_.
   - Bấm **Tạo nhanh PIN cho tất cả sân** _(hoặc nhập PIN 4–6 số riêng cho từng `Sân 1..N`, kèm tên trọng tài tùy chọn rồi bấm **Lưu PIN**)_. Toàn bộ PIN được mã hóa bcrypt (`court_pins`).
   - Bấm **Sao chép tin nhắn gửi Zalo** để gửi trọn bộ **Mã PIN từng sân**, link vào thẳng sân (`/tournaments/{slug}/court/{sân}`) hoặc link đăng nhập chung (`/login?tab=referee&slug={slug}`) cho tổ trọng tài.
   - Trọng tài mở link trên điện thoại → chọn **Giải**, chọn **Số sân** và nhập **Mã PIN** → vào thẳng bảng chấm điểm di động của riêng sân đó (hiển thị trận **Đang thi đấu**, hàng đợi **Sắp thi đấu** và các trận **Đã kết thúc** trên sân).
   - _(Tùy chọn)_ Vẫn giữ mục **Gán thêm bằng tài khoản Email đã xác minh** nếu trọng tài đã có tài khoản email trên hệ thống.
4. **Tự động chia giờ & chia sân (hoặc xếp thủ công từng trận)**:
   - Ngay phía trên danh sách trận, khối **Tự động chia giờ & chia sân** cho phép chọn:
     - **Phạm vi**: **Toàn giải** _(xen kẽ các nội dung để tận dụng tối đa sân trống)_ hoặc **chỉ nội dung đang chọn**.
     - **Trận áp dụng**: **Chỉ trận chưa xếp sân** hoặc **Xếp lại tất cả trận sẵn sàng**.
     - **Ngày & Giờ bắt đầu**, **Thời lượng/trận**, **Giãn cách sân**, **Nghỉ giữa 2 trận cùng VĐV**, **Khung nghỉ trưa (tùy chọn)** và tích chọn riêng **từng sân khả dụng** _(ví dụ chỉ mở Sân 1, 3, 4)_.
     - Bật **Chống trùng giờ VĐV đánh kiêm nhiều nội dung** để tự động giãn lịch theo cả mã VĐV lẫn họ tên _(tránh 1 VĐV phải đánh Đôi Nam và Đôi Nam Nữ cùng lúc)_.
   - Bấm **Xem trước lịch tự động** để kiểm tra **Ma trận Sân × Giờ**, rồi bấm **Áp dụng lịch** để lưu toàn bộ vào cơ sở dữ liệu trong một giao dịch nguyên tử (`batch_schedule_vt_matches`).
   - Sau khi lưu, **Bảng tổng thể lịch sân & khung giờ** luôn hiển thị cố định bên dưới (lọc được theo _Toàn giải_ hoặc _từng nội dung_, tự cập nhật tỷ số và trạng thái trực tiếp; bấm vào ô trận bất kỳ để cuộn tới thẻ trận tương ứng).
   - Ngay bên dưới là **Sơ đồ thi đấu từng nội dung** gồm các bảng xếp hạng & lịch từng bảng (`Bảng A`, `Bảng B`…), cây nhánh loại trực tiếp (tự dự kiến cặp vòng trong hoặc hiển thị nhánh chính thức) hoặc bảng đối đầu vòng tròn `N × N`.
   - Ngoài ra BTC vẫn có thể chỉnh sửa thủ công **Sân / Giờ / Thời lượng** trên từng trận ở trạng thái `ready`. Hệ thống tự chặn trùng sân và trùng lịch VĐV.
   - Trọng tài (trên bảng `/tournaments/{slug}/court/{sân}` bằng PIN/Email) hoặc BTC bấm **Bắt đầu trận**: giao diện trên điện thoại tự động chuyển sang **màn hình chấm điểm chuyên biệt** toàn màn hình _(ẩn thanh điều hướng và danh sách chờ; có nút **Hàng đợi** để xem nhanh khi cần)_. Với các nội dung **Đôi**, trọng tài chọn nhanh **ai giao cầu** và **ai nhận cầu** để hiển thị **sơ đồ 2D vị trí đứng (`Ô Phải` / `Ô Trái`)** — hệ thống tự đổi ô khi bên giao ghi điểm, **tự chuyển giao cầu & tự đánh dấu đúng người giao mới** theo điểm chẵn/lẻ khi bên nhận ghi điểm, và khôi phục chính xác vị trí khi bấm **`-1`** hoặc **`Hoàn tác điểm cuối`**.
   - **Nhập / sửa trực tiếp tỷ số ở `Lịch & tỷ số`:** ngay tại mục **Lịch & tỷ số** trên trang điều hành `/draw` / `/dispatch`, trang chi tiết `/tournaments/{slug}` (khi đăng nhập BTC) hoặc hàng đợi sân, BTC có thể nhập thẳng điểm từng ván (`Lưu tỷ số`), bấm **`Sửa tỷ số`** khi cần chỉnh lại hoặc **`Xóa tỷ số`** để đưa trận về trạng thái sẵn sàng. Tỷ số đồng bộ lên trang công khai `/tournaments/{slug}/results` và bảng điểm `/scoreboard`.
   - Sau khi tất cả trận vòng bảng hoàn tất ở thể thức `group_knockout`, bấm **Xếp nhánh từ kết quả bảng** để sinh vòng loại trực tiếp.
5. **Chạy thử bàn trọng tài & Đặt lại trước giờ bốc chính thức** _(nếu muốn diễn tập)_:
   - Trước khi bấm công bố kết quả cuối giải (`completed`), BTC có thể ghép cặp thử, công bố sơ đồ thử, phân sân và vào `/admin/tournaments/{slug}/dispatch` bấm **Bắt đầu** / `+1` điểm để kiểm tra luồng trọng tài.
   - Sau khi kiểm tra xong, cuộn xuống cuối trang `/draw` bấm **Đặt lại bốc thăm / chạy thử** → chọn **Xóa bảng & điểm thử nội dung này** _(chỉ xóa bảng & điểm của nội dung đang chọn)_ hoặc **Reset toàn giải về trước lúc ghép cặp & chia bảng** _(đưa giải về lại trạng thái mở đăng ký ban đầu để chờ bốc thăm chính thức)_. Toàn bộ danh sách VĐV đã duyệt, bậc trình/giới tính và phân công trọng tài theo sân đều được giữ nguyên.
6. **Công bố kết quả giải**:
   - Khi mọi nội dung hoàn tất trận chung kết, kiểm tra thứ hạng huy chương và bấm **Công bố kết quả giải**. Trạng thái giải chuyển sang `completed`, khóa chỉnh sửa vĩnh viễn và ghi nhận điểm lên `/rankings`. _(Không bấm nút này khi đang chạy thử)_.

---

## 7. Xử Lý Sự Cố & Ghi Chú Cho Quản Trị Kỹ Thuật

### 7.1. Tình huống thường gặp khi vận hành

| Vấn đề gặp phải                                                              | Nguyên nhân & Cách xử lý                                                                                                                                                                                              |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tài khoản mới đăng nhập xong **không thấy nút Tạo giải**                     | Tài khoản đang có vai trò `athlete`. Chủ giải cần đăng ký/kích hoạt hồ sơ tại `/register/organizer` (bảng `organizers`) hoặc được cấp `organizer`/`admin`.                                                            |
| Mở trang `/registrations` thấy **báo lỗi đỏ và danh sách nội dung bị trống** | Cơ sở dữ liệu Supabase chưa chạy đủ script migration (ví dụ thiếu `payment_proofs.rejected_at` hoặc thiếu `pairing_tier`). Chạy đủ chuỗi script bên dưới và `NOTIFY pgrst, 'reload schema'`.                          |
| Nút **Bật chế độ chia trình ghép cặp** báo `HAS_FIXED_ENTRIES`               | Nội dung đã có cặp ở dạng **đôi cố định** trong `tournament_entries`. Hãy chọn một nội dung mới/trống hoặc tạo nội dung mới với chế độ chia trình ngay từ bước Tạo giải.                                              |
| Không bấm được **Bốc thăm thử / Công bố sơ đồ** vì `PENDING_REGISTRATIONS`   | Còn hồ sơ đang `pending` (chưa hết hạn 15 phút) hoặc `waitlisted`. Vào `/registrations` duyệt hoặc từ chối hết trước khi bốc thăm bảng.                                                                               |
| Giỏ `A ↔ D` bị lệch (ví dụ `5 A - 3 D`) hoặc tổng số VĐV bị **số lẻ**        | Hạ/nâng 1–2 VĐV sát trình độ ở ranh giới sang giỏ kế cận bằng nút 1 chạm trên danh sách, hoặc bật **Cho phép ghép vớt bậc kế cận**. Nếu tổng số VĐV lẻ, 1 VĐV còn dư có thể ghép khi có người bổ sung hoặc làm dự bị. |

### 7.2. Thứ tự nạp Script SQL chuẩn cho Database Supabase mới

Khi khởi tạo hoặc nâng cấp cơ sở dữ liệu Supabase từ đầu, chạy lần lượt các tệp sau theo đúng thứ tự phụ thuộc (không chạy ngược `athlete_checkout.sql` sau `registration_reconciliation.sql` vì `registration_reconciliation.sql` áp lại policy bảo mật mới hơn):

1. [schema.sql](../sql/schema.sql) — 16 bảng cốt lõi, chỉ mục và RLS cơ bản.
2. [rpcs.sql](../sql/rpcs.sql) — các hàm `hold_registration_slot`, `is_tournament_organizer` và RPC giao dịch nền tảng.
3. [athlete_checkout.sql](../sql/athlete_checkout.sql) — cột `payment_proofs.rejected_at`, bucket riêng tư `vt-receipts`, `athlete_checkout` và `submit_vt_receipt`.
4. [registration_reconciliation.sql](../sql/registration_reconciliation.sql) — hàm phân quyền `can_manage_tournament`, policy đọc biên lai riêng tư và `review_vt_registration`.
5. [20261216064237_vt_competition.sql](../supabase/migrations/20261216064237_vt_competition.sql) — bảng `vt_referees`, RPC `vt_compete`, huy chương, xếp hạng `calculate_club_rankings`.
6. [manual_entry_management.sql](../sql/manual_entry_management.sql) — `add_manual_vt_entries` và `confirm_manual_vt_registration`.
7. [tiered_pairing_draw.sql](../sql/tiered_pairing_draw.sql) — cột `pairing_tier`, `paired_entry_id`, cập nhật luồng cá nhân hóa và 4 RPC `configure_event_pairing`, `update_registration_tiers`, `commit_tiered_pairs`, `reset_tiered_pairs`.
8. [auto_schedule_matches.sql](../sql/auto_schedule_matches.sql) — RPC `batch_schedule_vt_matches` lưu đồng loạt giờ & sân tự động một cách nguyên tử, chặn trùng sân và trùng VĐV toàn giải.
9. [manage_vt_registrations.sql](../sql/manage_vt_registrations.sql) — các RPC `update_vt_registration` và `delete_vt_registration` cho phép BTC sửa thông tin / chuyển nội dung hoặc xóa VĐV đã đăng ký một cách giao dịch, đồng bộ `athletes` & `tournament_entries` và chặn xóa sau khi đã bốc thăm bảng.
10. [public_tiered_roster.sql](../sql/public_tiered_roster.sql) — RPC `list_public_vt_entries` hiển thị công khai cả VĐV cá nhân đã duyệt ở nội dung chia trình (kèm `entry_kind = 'individual'`, trạng thái chờ ghép cặp và giới tính `gender` để tách cột Nam/Nữ cho `Đôi Nam - Nữ`) lẫn các cặp chính thức trong `tournament_entries` mà không lộ PII hay bậc trình nội bộ.
11. [public_banner_storage.sql](../sql/public_banner_storage.sql) — bucket công khai `vt-banners` cho ảnh bìa giải đấu thật do BTC tải lên (giới hạn 5 MB, tách biệt hoàn toàn với bucket biên lai riêng tư `vt-receipts`).
12. [reset_competition_draw.sql](../sql/reset_competition_draw.sql) — RPC `reset_vt_competition_draw` cho phép chủ giải/admin reset toàn bộ bảng đấu, lịch sân và điểm chạy thử (tùy chọn mở khóa ghép cặp chia trình) trước khi công bố kết quả chính thức.
13. [court_pin_referee.sql](../sql/court_pin_referee.sql) — hardening bảng `court_pins` và bổ sung 5 RPC (`list_tournament_court_pins`, `set_tournament_court_pin`, `verify_court_pin`, `court_pin_get_board`, `vt_court_score`) phục vụ cấp PIN trọng tài theo sân, tải bảng sân di động, chấm điểm `+1` và hoàn tác `-1` / mở lại ván an toàn qua mã hóa `pgcrypto`.
14. _(Chỉ khi cần tạo auth trigger local)_: [auth_setup.sql](../sql/auth_setup.sql).
