# 06. Kế hoạch tháng

Viết theo code. Tên artboard là file `.dc.html` trong prototype.

## Quy tắc chung

- Tháng mở mặc định là tháng nghiệp vụ (giờ Việt Nam, `lib/dates`).
- Desktop dùng dialog. Mobile dùng bottom sheet. Riêng "Gửi tiết kiệm thay" là dialog giữa màn hình ở cả hai.
- Số tiền đầy đủ: `8.000.000 ₫`. Số rút gọn: `8 triệu ₫` (`lib/formatters.ts`).

## 1. Màn Kế hoạch (`/planning`)

- **Điểm vào:** sidebar hoặc tab "Kế hoạch".
- **Code:** `app/(app)/planning/` (`PlanningClient`, `DesktopPlanningView`, `MobilePlanningView`), `lib/planning.ts`, `features/planning/planModel.ts`.
- **Artboard:** `Planning`, `M-Planning`, `planOtherOpen`.
- **Layout desktop:** đầu trang có nhãn "Kế hoạch", tiêu đề "Kế hoạch Tháng", nút "Hôm nay" (chỉ khi không ở tháng hiện tại), bộ chọn tháng. Cột trái cuộn. Cột phải là thẻ "Phân bổ tháng này" (hiện cạnh từ 1280px, nhỏ hơn thì xếp dưới).
- **Layout mobile:** thẻ "Thu nhập tháng", dải 3 số, cảnh báo bảo hiểm, thẻ phân bổ, các mục, thử thách.

### Dữ liệu và thao tác

| Phần | Hiển thị | Thao tác |
|---|---|---|
| Tóm tắt | Thu nhập, Đã phân bổ, Còn lại (xanh/đỏ), % Tiết kiệm, công thức tỷ lệ | Sửa thu nhập, "⋯" → "Xóa kế hoạch" |
| Cảnh báo bảo hiểm | Phí còn thiếu, hạn đóng (chỉ tháng hiện tại) | Không |
| Theo mục tiêu | Mục tiêu, số khoản, % đã góp, kế hoạch, đã góp | "Gửi thêm", "Quản lý tiết kiệm", thao tác từng dòng |
| Chi phí cố định | Tên, số tiền, trạng thái, kỳ trả góp nợ (chỉ đọc) | "Quản lý", menu "⋯" |
| Bảo hiểm | Thành viên, quan hệ, mặc định, tháng này | "Thêm thành viên", menu "⋯" |
| Khoản khác | Mô tả, số tiền (desktop mặc định đóng) | "Thêm khoản", sửa |
| Thẻ phân bổ | Tổng, % thu nhập, thanh tỷ lệ, còn lại, "Đã góp tháng này" | Không |
| Thử thách tiết kiệm | Xem spec 04. Hiện cả khi tháng chưa có kế hoạch | |

### Trạng thái

- **Đang tải:** skeleton (`planLoading`).
- **Lỗi:** "Không tải được kế hoạch", nút "Thử lại" (`planError`). Trước đó tự thử lại sau 1,5s và 4s, trong tối đa 15s (`lib/readPacing.ts`).
- **Chưa có kế hoạch** (API trả 404): "Chưa có kế hoạch cho {tháng}", nút "Thêm thu nhập" (`planEmpty`).
- Đổi tháng nhanh: chỉ tải sau khi dừng 300ms (`MONTH_SETTLE_MS`).
- Có cache `localStorage` 2 phút.

### Công thức (`usePlanningDerivations`)

- Chi phí cố định = tổng (ghi đè, nếu không thì mặc định; bỏ qua = 0) + kỳ trả góp nợ.
- Bảo hiểm = tổng (ghi đè, nếu không thì làm tròn(phí năm / 12)), trừ thành viên bị bỏ qua.
- Đã phân bổ = mục tiêu + cố định + bảo hiểm + khoản khác.
- Còn lại = thu nhập − đã phân bổ − tiền đã đánh dấu trong thử thách.
- % Tiết kiệm = làm tròn((mục tiêu + bảo hiểm + thử thách) / thu nhập × 100).
- Kế hoạch của mục tiêu = DCA đã seed + tiết kiệm định kỳ. % góp = min(100, làm tròn(đã góp / kế hoạch × 100)).
- Đã góp = lệnh mua đã ghi (có số CCQ) + tiền gửi gắn kế hoạch + khoản định kỳ đã ghi nhận (không đếm hai lần) (`lib/planning.ts`).
- Thiếu phí bảo hiểm = phí − đã tích lũy − sẽ để dành. Chỉ tính khi còn dưới 12 tháng.

## 2. Dòng kế hoạch và menu

Artboard: `planMenus`, `planMenusM`.

| Loại dòng | Nút chính | Menu "⋯" |
|---|---|---|
| Tiết kiệm định kỳ | "Ghi nhận" / "Đã gửi" | Ghi nhận đã gửi tháng này; Đổi số tiền tháng này; Sửa kế hoạch định kỳ; Khôi phục mặc định (khi đã ghi đè); Bỏ qua tháng này |
| Định kỳ đã bỏ qua | | Bao gồm tháng này |
| DCA chờ mua | "Mua" | Ghi nhận mua tháng này; Gửi tiết kiệm thay; Bỏ qua tháng này |
| DCA đã mua | "Đã mua" | Không có |
| DCA đã bỏ qua | "Khôi phục" | |
| DCA đã gửi tiết kiệm | "Đã gửi TK" | Huỷ gửi tiết kiệm (xoá sổ) |
| Chi phí cố định, bảo hiểm | | Ghi đè số tiền; Khôi phục mặc định; Bỏ qua tháng này / Bao gồm tháng này |
| Trả góp nợ | | Chỉ đọc: "Trả góp · sửa ở Tổng quan" hoặc "✓ Đã trả" |

- Bỏ qua chi phí cố định hoặc định kỳ = lưu ghi đè số 0. Bỏ qua bảo hiểm = thêm vào danh sách loại trừ. Bỏ qua DCA = tạo `dca-skips`, server xoá dòng chờ mua.
- Toast: "Đã bỏ qua X", "Đã khôi phục X", "Đã ghi đè"; lỗi "Có lỗi, vui lòng thử lại" (`usePlanningActions`).
- Nhãn "Sổ đã tất toán" / "Sổ đã bị xoá" hiện khi khoản định kỳ mất liên kết sổ. Bấm để xem giải thích.
- "Mua", "Ghi nhận", "Gửi thêm" mở form Thêm giao dịch (spec 05).

## 3. Thu nhập và xoá kế hoạch

- **Artboard:** `planIncome`, `planIncomeM`, `planIncomeNew`, `planDelete`, `planDeleteM`.
- Trường "Thu nhập tháng (VND)". Tháng mới được điền sẵn thu nhập trước đó (`previous_salary_vnd`).
- Phải > 0. Desktop khoá nút Lưu. Mobile báo "Vui lòng nhập thu nhập hợp lệ".
- Xoá: "Toàn bộ dữ liệu kế hoạch cho {tháng} sẽ bị xoá vĩnh viễn." Lệnh mua đã ghi vẫn còn (`plan_id` = null). DCA chờ mua bị xoá.

## 4. Ghi đè số tiền và khoản khác

- **Artboard:** `planOverride(M)`, `planOtherAdd(M)`, `planOtherEdit(M)`.
- Ghi đè: phải > 0 (muốn bằng 0 thì dùng "Bỏ qua"). Có nút "Mặc định: X".
- Khoản khác: "Mô tả", "Số tiền (VND)". Mobile báo "Vui lòng nhập mô tả", "Vui lòng nhập số tiền hợp lệ". UI không có nút xoá khoản khác (xem mục cuối).

## 5. Quản lý tiết kiệm định kỳ

- **Artboard:** `planRSList`, `planRSAdd`, `planRSEdit`, `planRSDelete`, `planRSState` (mỗi cái có bản `M`).
- **Code:** `RecurringSavingManager.tsx`, `app/api/v1/recurring-savings/`.
- Danh sách: "N khoản · X/tháng"; tên, mục tiêu, số tiền, khoảng tháng ("Th3 2026 → Th6 2026", "∞", "Hàng tháng"); sửa, xoá.
- Form: Phân bổ vào; Gắn với sổ tiết kiệm (ẩn nếu không có sổ phù hợp); Ngân hàng / sản phẩm; Số tiền hàng tháng; Bắt đầu từ; Kết thúc.
- Đổi số tiền khi sửa: chọn "Từ tháng X" hoặc "Mọi tháng". Tháng đã ghi nhận hoặc đã có số riêng không đổi.
- Bỏ trống tháng bắt đầu: áp dụng cả tháng đã qua. Bỏ trống tháng kết thúc: vô thời hạn.
- Validation: "Cần nhập tên", "Cần nhập số tiền". Server từ chối mục tiêu đã lưu trữ và sổ không hợp lệ.
- Ghi nhận vào sổ tích luỹ: `POST /api/v1/recurring-savings/{id}/topup` (một RPC, không đếm hai lần, cần lãi suất).

## 6. Quản lý chi phí cố định

- **Artboard:** `planFEList`, `planFEAdd`, `planFEEdit`, `planFEDelete` (có bản `M`).
- Trường: Tên Chi phí; Danh mục (Nhà ở, Ăn uống, Tiện ích, Đi lại, Bảo hiểm, Cha mẹ, Giáo dục, Dịch vụ thuê bao, Khác); Số tiền; Hiệu lực từ / đến (tùy chọn).
- Validation: "Tên chi phí là bắt buộc.", thiếu danh mục, "Số tiền phải lớn hơn 0.".

## 7. Gửi tiết kiệm thay DCA

- **Artboard:** `planPark(M)`, `planUnpark(M)`.
- **Code:** `useParkDca`, `app/assets/components/ParkDcaSheet.tsx`, RPC `park_dca_lines_in_deposit`.
- Trường: Ngân hàng (tùy chọn); gộp thêm DCA khác cùng mục tiêu; Số tiền gửi; Lãi suất (%/năm); Kỳ hạn (mặc định 6 tháng); Ngày gửi (mặc định hôm nay).
- Nút "Gửi tiết kiệm" chỉ bật khi số tiền, lãi suất, kỳ hạn > 0 và có ngày.
- DB từ chối: ngày gửi ở tương lai, đáo hạn không sau ngày gửi, DCA đã mua hoặc đã gửi, khác mục tiêu.
- Dòng đã gửi vẫn tính là "kế hoạch"; sổ tính vào "đã góp".
- Huỷ: xác nhận "Giữ lại" / "Xoá sổ"; sổ bị xoá, DCA quay lại chờ mua.

## API

| API | Dùng cho |
|---|---|
| `GET /api/v1/monthly-plans?month&year&full=true` | Tải kế hoạch. Gọi RPC `seed_and_sync_plan_dca` trước; lỗi bất kỳ phần nào → 500 |
| `POST /api/v1/monthly-plans`, `PUT/DELETE /[id]` | Thu nhập, xoá. Trùng tháng → 409 |
| `/[id]/other-expenses[/{expenseId}]` | Khoản khác |
| Route ghi đè (fixed-expense, recurring-saving, insurance), `excluded-insurance`, `dca-skips`, `dca-skips/park` | Theo từng dòng (dưới `/monthly-plans/[id]`) |
| `/api/v1/fixed-expenses`, `/api/v1/recurring-savings` | Hai màn quản lý |
| `GET /api/v1/banks` | Danh sách ngân hàng |
| `/api/v1/savings-challenges` | Thử thách |

## Chưa chắc / cần xác nhận

- Modal "Thêm thành viên" bảo hiểm thuộc spec 04, không vẽ ở đây.
- Prototype dùng dữ liệu giả; số trong thẻ "Đã góp" chỉ để minh hoạ.

## Phát hiện khi đọc code

1. Lỗi server hiện nguyên văn tiếng Anh trên giao diện tiếng Việt: form chi phí cố định (`FixedExpenseManager.tsx`, `setFormError(error || …)`), ví dụ `"Active from" must be before "Active until".` (`lib/effectiveRange.ts`); form tiết kiệm định kỳ và "Gửi tiết kiệm thay" cũng hiện `error` của server.
2. "Gửi tiết kiệm thay": dòng "Đáo hạn" hiện ngày dạng ISO `YYYY-MM-DD`, khác định dạng ngày ở chỗ khác.
3. Dòng bị bỏ qua: desktop vẫn hiện số tiền (gạch ngang), mobile hiện 0 (gạch ngang). Không nhất quán.
4. Không xoá được "Khoản khác" trên giao diện. API `DELETE /api/v1/monthly-plans/{id}/other-expenses/{expenseId}` có sẵn, nhưng không nơi nào trong `app`, `components`, `features` gọi nó (`planActions.ts` chỉ thêm và sửa).
