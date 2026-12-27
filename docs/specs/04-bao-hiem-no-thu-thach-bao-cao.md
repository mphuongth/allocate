# Bảo hiểm, Khoản nợ, Cho vay, Thử thách tiết kiệm, Báo cáo

## 1. Bảo hiểm

**Vào từ:** khối "Bảo hiểm" ở Tổng quan. Desktop: cột phải. Mobile: sheet.
Artboard: `asInsuranceDetail[M]`, `asInsurancePaid`, `asInsuranceAdd[M]`, `asInsuranceEdit[M]`, `asInsurancePay[M]`, `asInsuranceSave[M]`, `asInsuranceRemove[M]`, `asInsuranceDeleteSaving[M]`.

**Danh sách:** tên, quan hệ, trạng thái, "Hạn đóng {ngày}", "Đã để dành {số tiền} / {phí năm}", số còn thiếu, thanh tiến độ.
Khi trống: "Chưa theo dõi hợp đồng bảo hiểm nào" + "Thêm thành viên" / "Để sau" (nhớ trong localStorage). Đã bấm "Để sau" thì hiện "Chưa có thành viên nào".

**Trạng thái** (`insuranceStatus`, `lib/finance.ts`): Quá hạn (đã qua hạn), Sắp đến hạn (≤ 30 ngày), Chưa đến hạn. Đúng ngày hạn: "Đến hạn hôm nay".
Đã đóng: "Đã đóng kỳ {ngày}". Kỳ gọi theo ngày đến hạn, không theo năm trả tiền. Trên desktop, nhãn trạng thái ở chi tiết ghi "Đã thanh toán"; tên kỳ nằm ở khung ngay dưới. Khi hạn tiếp theo đã gần, nhãn quay về trạng thái theo hạn (`insurancePaidState`, `app/assets/components/insuranceShared.ts`).

**Thêm / sửa thành viên:** Họ tên (bắt buộc), Mối quan hệ (Bản thân, Vợ/Chồng, Con, Cha/Mẹ, Khác), Phí bảo hiểm năm, "Ngày đến hạn đóng phí" (form sửa ghi "Ngày đóng phí"). Ô "Kỳ này đã đóng" chỉ có khi thêm và ngày đến hạn đã tới; đánh dấu thì hạn chuyển sang năm sau. "Cần để dành mỗi tháng" = phí năm / 12.
API: `POST /api/v1/insurance-members`, `PUT/DELETE …/{id}`.

**Chi tiết**
- KPI: phí năm, đã tích lũy, tiến độ, mỗi tháng.
- **Đã đóng phí năm:** chọn ngày thanh toán. Hộp thoại hiện kỳ được thanh toán, kỳ tiếp theo, phí cần đóng, phần dự phòng tính cho kỳ này, phần chưa dự phòng và phần chuyển sang kỳ sau (chỉ gồm tiền ghi sau ngày thanh toán). Chưa để dành đủ thì có cảnh báo nhưng vẫn xác nhận được. `POST …/{id}/mark-paid` dời hạn thêm 12 tháng.
- Kỳ hiện tại đã đóng thì nút đổi thành "Đóng sớm phí kỳ {ngày}". Có **Hoàn tác** một lần đóng gần nhất (`…/mark-paid/undo`). Phía dưới hiện dự phòng cho kỳ tiếp theo: còn thiếu bao nhiêu, hoặc đã đủ.
- **Để dành thêm:** số tiền (có "Gợi ý") và ngày. `POST /api/v1/insurance-savings`.
- "Lịch sử để dành hằng tháng": các khoản đã ghi, và các tháng có trong kế hoạch nhưng "Chưa xác nhận". Bấm "Xác nhận" từng tháng, hoặc xác nhận tất cả; khoản được ghi vào ngày 1 của tháng đó.
- "Các lần đóng phí gần đây" (tối đa 2 lần), khoản để dành của các kỳ đã đóng. Xoá từng khoản và xoá thành viên đều có xác nhận.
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

**Chi tiết:** còn nợ, gốc đã trả, lãi đã trả, lãi chưa trả, lịch sử (sửa và xoá được từng lần).
**Ghi nhận trả kỳ** (`DebtDetailDialog.tsx`, `previewPayment` trong `lib/debts.ts`)
- Ngày không ở tương lai. Vượt số còn nợ thì khoá nút lưu và báo số vượt.
- Trước khi lưu, form hiện: tổng tiền trả, phần gốc, phần lãi, còn nợ trước và sau, kỳ tới, thay đổi của tài sản ròng đang theo dõi.
- Có ghi chú khi trả ít hơn hoặc nhiều hơn số mỗi kỳ, trả sớm, trả muộn, hoặc trả hết nợ. Luôn nhắc phần gốc và lãi là ước tính, cần so với sao kê.
- **Sửa một lần trả** (nút bút chì): đổi ngày hoặc số tiền, form so "Còn nợ hiện tại" với "Còn nợ sau khi sửa". Các lần trả sau được chia lại gốc và lãi.
- **Xoá một lần trả:** có hỏi lại, kèm số còn nợ sau khi xoá.
- App không theo dõi tiền mặt, nên trả nợ làm tài sản ròng **tăng** (form có cảnh báo).

**Giới hạn:** mỗi lần trả được đếm là một kỳ, dù trả thiếu. Không có ô phí. Không tính lãi phạt hay lãi lẻ ngày. Trả trước ngày đến hạn thì lãi của kỳ đó chưa phát sinh trong app, nên tiền trừ vào lãi còn thiếu (nếu có) rồi vào gốc.

API: `/api/v1/debts`, `…/{id}`, `…/{id}/payments[/{paymentId}]`. Kỳ trả nợ cũng hiện ở trang Kế hoạch.

## 3. Cho vay

Artboard: `asLoanForm[M]`, `asLoanDetail[M]`, `asLoanReceipt[M]`, `asLoanExtend[M]`, `asLoanDelete[M]`.

**Form:** người vay, số tiền, lãi suất (tuỳ chọn), kỳ hạn, tổng phải trả (tự tính, sửa được, ≥ gốc), ngày cho vay (không ở tương lai), ghi chú. Lãi > 20%/năm thì app cảnh báo trần lãi theo Điều 468 BLDS 2015 (câu chữ trong app; hãy hỏi luật sư nếu cần chắc).

**Công thức** (`lib/loansGiven.ts`)
- Tổng phải trả = gốc + gốc × r × số tháng / 1200.
- Hạn = ngày cho vay + kỳ hạn.
- Mỗi lần nhận chia thành gốc và lãi: gốc = số nhận × gốc chưa thu / số còn phải thu, làm tròn đến đồng. Lần nhận cuối lấy hết phần gốc còn lại.
- Phần gốc được lưu lúc ghi nhận (`loan_receipts.principal_vnd`). Sửa hoặc gia hạn khoản cho vay không chia lại các lần đã nhận.
- Chỉ **gốc chưa thu** tính vào Tổng tài sản. Cho vay làm tài sản ròng tăng, nhận lại tiền làm giảm, vì app không theo dõi tiền mặt (form có ghi chú).
- Trạng thái: Đúng hạn, Sắp đến hạn (≤ 7 ngày), Quá hạn, Đã thu đủ.

**Chi tiết:** còn phải thu, hạn / số ngày quá hạn, đã nhận, gốc đã thu, lãi đã nhận, lịch sử.
**Hành động**
- Ghi nhận tiền nhận: không vượt số còn lại, không trước ngày cho vay, không ở tương lai. Form cho xem trước phần gốc, phần lãi và số còn phải thu.
- Xoá một lần nhận: có xác nhận.
- Gia hạn: lãi thêm tính trên gốc còn lại.
- Sửa: điều khoản mới trái với phần gốc và lãi đã ghi thì bị từ chối (400 `terms_contradict_split`).
- Xoá khoản cho vay.

API: `/api/v1/loans-given`, `…/{id}`, `…/{id}/receipts[/{receiptId}]`.

## 4. Thử thách tiết kiệm

**Vị trí:** thẻ "Hôm nay" ở Tổng quan; cả tháng ở trang Kế hoạch. Thẻ ở trang Kế hoạch mặc định thu gọn, bấm "Mở lịch đánh dấu" để xem lịch; chưa chọn mức thì bấm "Chọn mức".
Artboard: `asChallengePick`, `asChallenge[M]`, `asChallengeCancel`.

**Luật** (`lib/savingsChallenge.ts`)
- Mỗi tháng chọn 1 mức: 1.000 đến 10.000 ₫, bước 1.000.
- Ngày d để dành (số ngày tháng + 1 − d) × mức. Ngày 1 nhiều nhất.
- Bắt đầu giữa tháng: mục tiêu tính từ ngày bắt đầu. Các ngày trước đó ghi "bổ sung", không bị tính là thiếu; tick thì số tiền và ngày đó được cộng vào mục tiêu tháng.
- Đã tick ≥ 1 ngày thì khoá mức (database chặn). Đổi mức và huỷ chỉ làm được với tháng hiện tại.
- Tháng trước tick bù được đến hết ngày 5.
- "Đang thiếu" = các ngày đã qua (không tính hôm nay) chưa tick.
- Chỉ là bảng đánh dấu, **không cộng vào tài sản**.
- Huỷ: xoá các ngày đã tick, có xác nhận.

API: `GET/POST /api/v1/savings-challenges`, `PATCH/DELETE …/{id}`, `…/{id}/days[/{day}]`.

## 5. Báo cáo danh mục (PDF)

**Vào từ:** "Xuất báo cáo" (desktop) hoặc icon tải xuống (mobile). Artboard: `asReport[M]`, `asReportDone`.

- Sheet xem trước: tài sản ròng, giá trị hiện tại, lãi/lỗ, số mục tiêu, danh sách nội dung.
- Số liệu đang cũ: khoá nút xuất, yêu cầu tải lại. Lỗi: "Không thể xuất báo cáo…".
- `POST /api/v1/report {locale}`: server tự tính lại số liệu, render PDF, tối đa 10 lần/phút (429 có Retry-After). Không kiểm tra được giới hạn thì từ chối (503).
- PDF gồm: tổng quan, phân bổ, từng mục tiêu, khoản chưa phân bổ, nợ và cho vay, lịch sử giao dịch (`components/report/PortfolioReport.tsx`). Không gồm bảo hiểm và kế hoạch tháng.
- Phần tổng quan ghi vốn góp thực tế, đã rút ra ngoài (nếu có), giá vốn còn nắm giữ, lãi/lỗ đã và chưa thực hiện, tổng và %, kèm ghi chú cách tính (công thức ở spec 03). Từng mục tiêu cũng vậy, với "Vốn đưa vào mục tiêu". Lãi/lỗ của từng tài sản chỉ tính trên phần đang giữ.
- Lịch sử giao dịch in tối đa 500 dòng mới nhất, dùng tên hành động như trong app, gồm cả các kỳ sổ đã đóng (`lib/reportTransactions.ts`).

## Chưa chắc / cần xác nhận
- Artboard không vẽ trang PDF, chỉ vẽ luồng xuất.

## Phát hiện khi đọc code
- Trạng thái bảo hiểm `ready` ("Đã tích lũy đủ") **không bao giờ xảy ra**: `insuranceStatus` không trả về giá trị này. Phần giao diện cho nó (`InsuranceCard.tsx`, `DesktopInsuranceDetail.tsx`) là code chết. Người đã tích lũy đủ 100% nhưng chưa đóng phí không thấy thông báo này.
- Tên file báo cáo là `allocate-report-<ngày>.pdf`, trong khi sản phẩm tên Cairn (`lib/generateReport.ts`, `app/api/v1/report/route.ts`).
