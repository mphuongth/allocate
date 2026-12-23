# 07. Quỹ đầu tư và giá

Viết theo code. Tên artboard là file `.dc.html` trong prototype.

## 1. Thư viện quỹ (`/funds`)

- **Điểm vào:** sidebar hoặc tab "Quỹ đầu tư".
- **Code:** `app/(app)/funds/` (`FundLibraryClient`, `useFundsData`, `DesktopFundLibraryView`, `MobileFundLibraryView`).
- **Artboard:** `Funds`, `M-Funds`, `planFundsEmpty`, `planFundsLoading`, `planFundsError`, `planFundsNoMatch`, `planFundDca`, `planFundsRefreshed`, `planFundMenuM`, `planFundSortM`.
- **Layout desktop:** ô tìm, lọc loại (Tất cả, Cổ phiếu, Trái phiếu, Cân bằng, ETF), "Làm mới", "Thêm quỹ đầu tư"; bảng cột Quỹ, Loại, Giá/CCQ, DCA mỗi tháng, sửa/xoá; hộp "Về cập nhật giá".
- **Layout mobile:** nút ↻ và "Thêm quỹ đầu tư" ở đầu trang; tìm; chip lọc và nút sắp xếp (Mã, Giá/CCQ, Tên); thẻ quỹ với menu "⋯" (Sửa quỹ, Xóa quỹ).

### Dữ liệu, thao tác, quy tắc

- Mỗi quỹ: mã, tên, loại, giá (2 số lẻ), "Cập nhật X trước" (khi tự động cập nhật), DCA (bật/tắt, số tiền, mục tiêu).
- Sắp xếp mặc định theo mã, tăng dần. Tìm theo tên hoặc mã.
- "Giải thích: DCA, NAV, CCQ": bấm từ để xem định nghĩa.
- Bật DCA khi chưa có số tiền: toast nhắc nhập số tiền. Số tiền phải là số nguyên dương.
- "Làm mới" bị khoá nếu không quỹ nào tự động cập nhật giá.
- DCA đang bật sẽ sinh dòng chờ mua trong kế hoạch tháng (spec 06).

### Trạng thái

- Đang tải: skeleton. Lỗi: "Không tải được danh sách quỹ. Vui lòng thử lại.". Rỗng: "Chưa có quỹ đầu tư nào". Không khớp: "Không có quỹ nào khớp tìm kiếm.".
- Cache `localStorage` (`fundLibraryCache`) 2 phút.

## 2. Thêm / sửa quỹ

- **Artboard:** `planFundAdd`, `planFundEdit`, `planFundEditEtf`, `planFundFormError` (có bản `M`).
- Trường: "Chọn từ danh sách có sẵn" (chỉ khi thêm; ẩn nếu tải danh sách lỗi), Tên, Mã, Loại (mặc định Cổ phiếu), NAV (ETF: "Thị giá"), ô "Tự động cập nhật NAV/giá".
- Desktop: nút "Thêm quỹ đầu tư" hoặc "Lưu quỹ", báo lỗi từng trường. Mobile: luôn là "Lưu quỹ", khoá khi thiếu trường.

| Quy tắc (`lib/fundPayload.ts`) | |
|---|---|
| Tên | bắt buộc, tối đa 255 |
| Mã | bắt buộc, tối đa 50, viết hoa, không trùng |
| Loại | balanced, equity, debt, gold, etf |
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
| Quỹ mở | Fmarket (`lib/fmarket-nav.ts`) | Cache 60 giây, chuẩn hoá mã |
| ETF / HOSE | VNDirect lịch sử giá (`lib/hose-price.ts`) | giá × 1000; bỏ giá cũ hơn 14 ngày |
| Vàng | Bảng giá DOJI (`lib/scrape-gold.ts`) | Giá mua vào "NHẪN TRÒN", theo chỉ |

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
| `GET /api/funds/supported` | Danh sách chọn sẵn |
| `GET /api/v1/savings-goals` | Ô chọn mục tiêu DCA |
| `POST /api/v1/funds/refresh-nav` | Làm mới giá |

## Chưa chắc / cần xác nhận

- Chưa đọc các trường hợp tắt DCA khi đã có dòng kế hoạch (RPC `disable_fund_dca`) ở mức SQL.
- Mô tả quy tắc loại "gold": bộ lọc trên UI không có "Vàng", nhưng API nhận loại `gold`. Cần xác nhận có chủ ý không.
- Chưa mở thử trang khi bị giới hạn tần suất (chỉ đọc code).

## Phát hiện khi đọc code

1. "Làm mới" không kiểm tra `res.ok` (cả desktop và mobile, `handleRefreshNav`). Khi bị 429/503, người dùng chỉ thấy "Không làm mới được giá", không biết là bị giới hạn tần suất.
2. Thẻ quỹ mobile luôn ghi nhãn "NAV", kể cả ETF (`MobileFundLibraryView.tsx` ~ dòng 423), trong khi form dùng "Thị giá" cho ETF.
