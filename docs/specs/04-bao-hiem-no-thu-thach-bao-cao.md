# Bảo hiểm, Khoản nợ, Cho vay, Thử thách tiết kiệm, Báo cáo

## 1. Bảo hiểm

**Vào từ:** khối "Bảo hiểm" ở Tổng quan. Desktop: cột phải. Mobile: sheet.
Artboard: `asInsuranceDetail[M]`, `asInsurancePaid`, `asInsuranceAdd[M]`, `asInsuranceEdit[M]`, `asInsurancePay[M]`, `asInsuranceSave[M]`, `asInsuranceRemove[M]`, `asInsuranceDeleteSaving[M]`.

**Danh sách:** tên, quan hệ, trạng thái, hạn đóng, đã tích lũy / phí năm, thanh tiến độ.
Khi trống: nếu có mục tiêu đang theo dõi, hiện "{n} mục tiêu chưa được bảo vệ" + "Thêm thành viên" / "Để sau" (nhớ trong localStorage). Nếu không, "Chưa có thành viên nào".

**Trạng thái** (`insuranceStatus`, `lib/finance.ts`): Quá hạn (đã qua hạn), Sắp đến hạn (≤ 30 ngày), Chưa đến hạn. Đã đóng trong năm nay: "Đã thanh toán {năm}".

**Thêm / sửa thành viên:** Họ tên (bắt buộc), Mối quan hệ (Bản thân, Vợ/Chồng, Con, Cha/Mẹ, Khác), Phí bảo hiểm năm, Ngày đóng phí, ô "Kỳ này đã đóng" khi thêm. Đóng góp hàng tháng = phí năm / 12.
API: `POST /api/v1/insurance-members`, `PUT/DELETE …/{id}`.

**Chi tiết**
- KPI: phí năm, đã tích lũy, tiến độ, mỗi tháng.
- **Đã đóng phí năm:** xem phần tính cho kỳ này và phần chuyển kỳ sau, chọn ngày. `POST …/{id}/mark-paid`. Có **Hoàn tác** (`…/mark-paid/undo`).
- **Để dành thêm:** số tiền (có "Gợi ý") và ngày. `POST /api/v1/insurance-savings`.
- Lịch sử thanh toán, các kỳ đã đóng, xoá từng khoản và xoá thành viên (có xác nhận).
- "Đã tích lũy" chỉ tính tiền đã ghi nhận trong kỳ hiện tại. Kế hoạch tháng chưa xác nhận không được tính.

## 2. Khoản nợ

Artboard: `asDebtForm[M]`, `asDebtDetail[M]`, `asDebtPay[M]`, `asDebtDelete[M]`. Desktop: dialog. Mobile: sheet.

**Danh sách:** tên, "Kỳ {đã trả}/{tổng} · Kỳ tới", còn nợ, trạng thái, tổng còn nợ.

| Trường | Mặc định | Quy tắc |
|---|---|---|
| Tên | | Bắt buộc |
| Loại | Mua trả góp | Khoản vay / Mua trả góp |
| Bên cho vay | | Tuỳ chọn |
| Số tiền gốc | | > 0 |
| Cách tính lãi | Không lãi | Không lãi / Dư nợ giảm dần / Lãi phẳng |
| Lãi suất %/năm | | Khi có lãi: 0 < r ≤ 100 |
| Kỳ hạn | 12 | 1–600 tháng |
| Trả mỗi tháng | | > 0, có nút "Gợi ý" |
| Ngày đến hạn kỳ đầu | hôm nay | Bắt buộc |

**Công thức** (`lib/debts.ts`)
- Lãi tháng = gốc còn lại × r/12 (giảm dần) hoặc gốc ban đầu × r/12 (phẳng).
- Gợi ý: không lãi = gốc/kỳ; phẳng = gốc/kỳ + gốc×r/12; giảm dần = công thức niên kim. Làm tròn lên.
- Mỗi lần trả: trừ lãi trước, rồi gốc.
- Trạng thái: Quá hạn, Sắp đến hạn (≤ 7 ngày), Đúng hạn, Đã trả xong.

**Chi tiết:** còn nợ, gốc đã trả, lãi đã trả, lãi chưa trả, lịch sử (xoá được từng lần).
**Ghi nhận trả kỳ:** ngày không ở tương lai, không trả vượt số nợ. App không theo dõi tiền mặt, nên trả nợ làm tài sản ròng **tăng** (form có cảnh báo).
API: `/api/v1/debts`, `…/{id}`, `…/{id}/payments[/{paymentId}]`. Kỳ trả nợ cũng hiện ở trang Kế hoạch.

## 3. Cho vay

Artboard: `asLoanForm[M]`, `asLoanDetail[M]`, `asLoanReceipt[M]`, `asLoanExtend[M]`, `asLoanDelete[M]`.

**Form:** người vay, số tiền, lãi suất (tuỳ chọn), kỳ hạn, tổng phải trả (tự tính, sửa được, ≥ gốc), ngày cho vay (không ở tương lai), ghi chú. Lãi > 20%/năm thì app cảnh báo trần lãi theo Điều 468 BLDS 2015 (câu chữ trong app; hãy hỏi luật sư nếu cần chắc).

**Công thức** (`lib/loansGiven.ts`)
- Tổng phải trả = gốc + gốc × r × số tháng / 1200.
- Hạn = ngày cho vay + kỳ hạn.
- Mỗi lần nhận chia thành gốc và lãi. Chỉ **gốc chưa thu** tính vào Tổng tài sản.

**Chi tiết:** còn phải thu, hạn / số ngày quá hạn, đã nhận, gốc đã thu, lãi đã nhận, lịch sử.
**Hành động:** Ghi nhận tiền nhận (không vượt số còn lại, không trước ngày cho vay), Gia hạn, Sửa, Xoá.
API: `/api/v1/loans-given`, `…/{id}`, `…/{id}/receipts[/{receiptId}]`.

## 4. Thử thách tiết kiệm

**Vị trí:** thẻ "Hôm nay" ở Tổng quan; cả tháng ở trang Kế hoạch.
Artboard: `asChallengePick`, `asChallenge[M]`, `asChallengeCancel`.

**Luật** (`lib/savingsChallenge.ts`)
- Mỗi tháng chọn 1 mức: 1.000 đến 10.000 ₫, bước 1.000.
- Ngày d để dành (số ngày tháng + 1 − d) × mức. Ngày 1 nhiều nhất.
- Bắt đầu giữa tháng: chỉ tính từ ngày bắt đầu.
- Đã tick ≥ 1 ngày thì khoá mức.
- Tháng trước tick bù được đến hết ngày 5.
- "Đang thiếu" = các ngày đã qua (không tính hôm nay) chưa tick.
- Chỉ là bảng đánh dấu, **không cộng vào tài sản**.
- Huỷ: xoá các ngày đã tick, có xác nhận.

API: `GET/POST /api/v1/savings-challenges`, `PATCH/DELETE …/{id}`, `…/{id}/days[/{day}]`.

## 5. Báo cáo danh mục (PDF)

**Vào từ:** "Xuất báo cáo" (desktop) hoặc icon tải xuống (mobile). Artboard: `asReport[M]`, `asReportDone`.

- Sheet xem trước: tài sản ròng, giá trị hiện tại, lãi/lỗ, số mục tiêu, danh sách nội dung.
- Số liệu đang cũ: khoá nút xuất, yêu cầu tải lại. Lỗi: "Không thể xuất báo cáo…".
- `POST /api/v1/report {locale}`: server tự tính lại số liệu, render PDF, giới hạn tần suất (429 có Retry-After).
- PDF gồm: tổng quan, phân bổ, từng mục tiêu, khoản chưa phân bổ, nợ và cho vay, lịch sử giao dịch (`components/report/PortfolioReport.tsx`).

## Chưa chắc / cần xác nhận
- Chưa đọc giới hạn cụ thể của báo cáo (bao nhiêu lần mỗi phút).
- Artboard không vẽ trang PDF, chỉ vẽ luồng xuất.
- Chưa đọc kỹ route `PATCH` đổi mức thử thách.

## Phát hiện khi đọc code
- Trạng thái bảo hiểm `ready` ("Đã tích lũy đủ") **không bao giờ xảy ra**: `insuranceStatus` không trả về giá trị này. Phần giao diện cho nó (`InsuranceCard.tsx`, `DesktopInsuranceDetail.tsx`) là code chết. Người đã tích lũy đủ 100% không thấy thông báo này.
- Tên file báo cáo là `allocate-report-<ngày>.pdf`, trong khi sản phẩm tên Cairn (`lib/generateReport.ts`, `app/api/v1/report/route.ts`).
