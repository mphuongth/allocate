# 07. Quỹ đầu tư và giá

Viết theo code. Tên artboard là file `.dc.html` trong prototype.

## 1. Màn Quỹ đầu tư (`/funds`)

- **Điểm vào:** sidebar hoặc tab "Quỹ đầu tư".
- **Code:** `app/(app)/funds/` (`FundLibraryClient`, `useFundsData`, `useFundMutations`, `DesktopFundLibraryView`, `MobileFundLibraryView`, `FundHoldings`, `FundAddedNext`), `features/funds/`.
- Trang có hai phần: "Danh mục đang nắm giữ" ở trên, "Thư viện quỹ tham khảo" ở dưới.
- **Artboard:** `Funds`, `M-Funds`, `planFundsEmpty`, `planFundsLoading`, `planFundsError`, `planFundsNoMatch`, `planFundDca`, `planFundsRefreshed`, `planFundMenuM`, `planFundSortM`.
- **Layout desktop:** danh mục đang nắm giữ; ô tìm, lọc loại (Tất cả, Cổ phiếu, Trái phiếu, Cân bằng, ETF), "Làm mới", "Thêm quỹ đầu tư"; bảng cột Quỹ, Loại, Giá/CCQ, DCA mỗi tháng, sửa/xoá; hộp "Về cập nhật giá".
- **Layout mobile:** nút ↻ và "Thêm quỹ đầu tư" ở đầu trang; danh mục đang nắm giữ; tìm; chip lọc và nút sắp xếp (Mã, Giá/CCQ, Tên); thẻ quỹ với menu "⋯" (Sửa quỹ, Xóa quỹ).

### Danh mục đang nắm giữ (`FundHoldings`, `features/funds/holdings.ts`)

- Mỗi quỹ hiện một lần, cộng từ mọi mục tiêu và phần chưa phân bổ. Quỹ có giá trị lớn nhất đứng đầu.
- Mỗi dòng: mã, giá trị, số CCQ, "N nơi giữ", tỷ trọng (% trên tổng giá trị quỹ). Đầu phần có tổng giá trị.
- Bấm để mở: giá trị và số CCQ ở từng mục tiêu, "Lãi/lỗ chưa thực hiện", và "Lãi/lỗ đã thực hiện" nếu đã bán (tính cả phần đã bán ở mọi mục tiêu).
- Hiện 4 quỹ đầu. Còn nữa thì có "Xem thêm N quỹ" / "Thu gọn".
- Số CCQ viết theo số lẻ của quỹ (`lib/fundUnits.ts`, quy tắc đầy đủ ở spec 05). Số ghi nhận lẻ hơn mức đó thì giữ nguyên và có nhãn "Cần đối chiếu"; mở dòng ra để đọc lý do.
- Dữ liệu lấy từ API tổng quan. Tự đọc lại khi giá quỹ đổi hoặc khi có giao dịch mới được lưu.
- Rỗng: "Bạn chưa nắm giữ quỹ nào. …". Lỗi: "Chưa tải được danh mục. Hãy tải lại trang.".

### Thư viện: dữ liệu, thao tác, quy tắc

- Mỗi quỹ: mã, tên, loại, giá (2 số lẻ), nguồn và tuổi của giá, DCA (bật/tắt, số tiền, mục tiêu).
- Dưới giá: "Tự động" hoặc "Nhập tay", rồi "Ghi nhận X trước". Từ 7 ngày có thêm "giá cũ" (`FundNavAge`). Thời gian là lúc app ghi nhận giá, không phải ngày quỹ công bố NAV; dòng chú thích trên danh sách nói rõ điều này và nêu nguồn giá.
- Bản thử (`NEXT_PUBLIC_SAMPLE_PRICES`): nhãn là "Giá mẫu", và các câu về làm mới giá nói rõ đây là mô phỏng.
- Sắp xếp mặc định theo mã, tăng dần. Tìm theo tên hoặc mã.
- "Giải thích: DCA, NAV, CCQ": bấm từ để xem định nghĩa.
- Bật DCA mới chỉ mở ô nhập số tiền, chưa lưu. Bỏ trống thì DCA tắt lại, toast "DCA chưa bật. Hãy nhập số tiền mua mỗi tháng.". Số tiền phải là số nguyên dương. Nếu không lưu được tháng bắt đầu, app tắt lại DCA và báo lỗi.
- Bật DCA hoặc đổi số tiền ở đây tính từ tháng hiện tại. Các tháng trước giữ nguyên. Muốn chọn tháng, tạm dừng hoặc kết thúc: dùng "Khoản định kỳ" ở Kế hoạch (spec 06).
- Tắt DCA (RPC `disable_fund_dca`): xoá số tiền, mục tiêu và mọi dòng chờ mua ở các tháng; xoá luôn lịch sử mức cũ và các đợt tạm dừng. Lệnh đã mua giữ nguyên.
- "Làm mới" bị khoá nếu không quỹ nào tự động cập nhật giá.
- DCA đang bật sẽ sinh dòng chờ mua trong kế hoạch tháng (spec 06).

### Trạng thái

- Thư viện đang tải: skeleton. Lỗi: "Không tải được danh sách quỹ. Vui lòng thử lại.". Rỗng: "Chưa có quỹ đầu tư nào". Không khớp: "Không có quỹ nào khớp tìm kiếm.".
- Cache `localStorage` (`fundLibraryCache`) 2 phút.

## 2. Thêm / sửa quỹ

- **Artboard:** `planFundAdd`, `planFundEdit`, `planFundEditEtf`, `planFundFormError` (có bản `M`).
- Chỉ khi thêm: "Chọn từ danh sách có sẵn" và ô "Tìm theo mã hoặc tên quỹ" (`FundSearch`, bỏ dấu, hiện tối đa 6 kết quả). Chọn một quỹ thì điền sẵn mã, giá, tên, loại (nếu nguồn có ghi) và bật tự động cập nhật. Ẩn nếu tải danh sách lỗi. Quỹ đã thêm và ETF không có trong danh sách.
- Trường: Tên, Mã, Loại (mặc định Cổ phiếu), NAV (ETF: "Thị giá"), ô "Tự động cập nhật NAV/giá".
- Desktop: nút "Thêm quỹ đầu tư" hoặc "Lưu quỹ", báo lỗi từng trường. Mobile: luôn là "Lưu quỹ", khoá khi thiếu trường.
- Thêm xong: hộp "Đã thêm quỹ X vào thư viện" (`FundAddedNext`), nhắc rằng quỹ trong thư viện chưa phải là khoản đầu tư. "Ghi nhận khoản đầu tư" mở form Thêm giao dịch với quỹ này (spec 05); "Để sau" đóng hộp.

| Quy tắc (`lib/fundPayload.ts`) | |
|---|---|
| Tên | bắt buộc, tối đa 255 |
| Mã | bắt buộc, tối đa 50, viết hoa, không trùng. Bật tự động cập nhật thì mã phải có trên nguồn giá (không hỏi được nguồn thì vẫn cho lưu) |
| Loại | balanced, equity, debt, gold, etf. Form không cho chọn gold |
| NAV | ≥ 0,01; khi tạo được để trống nếu bật tự động cập nhật |

- Lỗi: "Tên là bắt buộc.", "Mã là bắt buộc.", "NAV phải lớn hơn 0.", "Thị giá phải lớn hơn 0.", "Mã quỹ này đã tồn tại…", "Không tìm thấy mã “X” trên nguồn giá…", "Hiện chưa lấy được giá…".

## 3. Xoá quỹ

- **Artboard:** `planFundDelete(M)`, `planFundDeleteBlocked`.
- "Thao tác này sẽ xóa vĩnh viễn X. Hành động này không thể hoàn tác."
- Server trả 409 nếu quỹ còn giao dịch (`fund_has_transactions`) hoặc đang dùng trong kế hoạch (`fund_in_use`). Toast giải thích cách gỡ.

## 4. Cập nhật giá

### Bấm "Làm mới"

- `POST /api/v1/funds/refresh-nav`. Giới hạn 5 lần / 60 giây (RPC `check_nav_refresh_rate_limit`); quá → 429.
- Toast "Đã cập nhật N[, lỗi M]".

### Nguồn giá

| Loại | Nguồn | Quy tắc |
|---|---|---|
| Quỹ mở | Fmarket (`lib/fmarket-nav.ts`) | Cache 60 giây, chuẩn hoá mã. Đọc cả tên và loại quỹ |
| ETF / HOSE | VNDirect lịch sử giá (`lib/hose-price.ts`) | giá × 1000; bỏ giá cũ hơn 14 ngày |
| Vàng | Bảng giá DOJI (`lib/scrape-gold.ts`) | Giá mua vào "NHẪN TRÒN", theo chỉ |

- Chọn nguồn theo loại quỹ: `lib/fundPricing.ts`. Một nguồn lỗi chỉ làm lỗi các quỹ của nguồn đó.

### Vàng

- `GET /api/v1/gold-price`; `POST /api/v1/gold-price/refresh` (có giới hạn tần suất; lỗi lấy giá → 502).
- Không có thẻ giá vàng trong UI. Đồng bộ giá nằm ở màn Cài đặt (`GET /api/v1/prices/last-sync`, spec 02).

### Cron (`vercel.json`, vùng `hnd1`)

| Route | Lịch UTC | Giờ Việt Nam |
|---|---|---|
| `/api/cron/refresh-gold` | `0 2 * * *` | 09:00 |
| `/api/cron/refresh-navs` | `0 11 * * *` | 18:00 |

- Cần `Authorization: Bearer CRON_SECRET` (`lib/cron-auth.ts`, so sánh thời gian hằng). Dùng client admin, chạy cho mọi người dùng.
- `refresh-navs` trả `{updated, failed}`; vàng lỗi lấy giá → 502.

## API

| API | Dùng cho |
|---|---|
| `GET/POST /api/funds`, `GET/PUT/DELETE /api/funds/[id]` | Quỹ (chú ý: không có `/v1`) |
| `GET /api/funds/supported` | Danh sách chọn sẵn và tìm quỹ. Nguồn lỗi → 502 |
| `GET /api/v1/savings-goals` | Ô chọn mục tiêu DCA |
| `POST /api/v1/funds/refresh-nav` | Làm mới giá |

## Chưa chắc / cần xác nhận

- Loại "gold": form và bộ lọc không có "Vàng" (có chủ ý, theo chú thích ở `features/funds/fundListModel.ts`), nhưng API vẫn nhận loại `gold`. Cần xác nhận API có nên nhận không.
- Chưa mở thử trang khi bị giới hạn tần suất (chỉ đọc code).

## Phát hiện khi đọc code

1. "Làm mới" không kiểm tra `res.ok` (cả desktop và mobile, `handleRefreshNav`). Khi bị 429/503, người dùng chỉ thấy "Không làm mới được giá", không biết là bị giới hạn tần suất.
2. Thẻ quỹ mobile luôn ghi nhãn "NAV", kể cả ETF (`MobileFundLibraryView.tsx` dòng 425), trong khi form dùng "Thị giá" cho ETF.
