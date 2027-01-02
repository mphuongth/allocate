# Bảo hiểm, Khoản nợ, Cho vay, Thử thách tiết kiệm, Báo cáo, Tiền thưởng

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

**Danh sách:** tên, "Đã trả {n}/{tổng} kỳ · Kỳ tới", phần kỳ trả dở ("Kỳ N đã trả X, còn thiếu Y."), còn nợ, trạng thái, tổng còn nợ.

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
- Mỗi lần trả: trừ lãi trước, rồi gốc. Có nhập lãi theo sao kê thì dùng số đó, phần còn lại là gốc.
- **Một kỳ được tính là đã trả khi tiền đủ**, không phải theo số lần trả. Nhiều lần trả nhỏ có thể gộp thành một kỳ; một lần trả lớn có thể đủ nhiều kỳ. Hạn trả chỉ sang tháng sau khi kỳ hiện tại đã đủ.
- Trả trước ngày đến hạn: ước tính lãi trọn kỳ.
- Lần trả ghi trước khi có các loại này (cột `kind` trống) vẫn tính một lần là một kỳ, cho tới khi được sửa.
- Trạng thái: Quá hạn, Sắp đến hạn (≤ 7 ngày), Đúng hạn, Đã trả xong.

**Chi tiết:** còn nợ, gốc đã trả, lãi đã trả, lãi chưa trả, lịch sử (sửa và xoá được từng lần).
**Ghi nhận lần trả** (`DebtPaymentForm.tsx`, `previewPayment` trong `lib/debts.ts`)

| Loại khoản trả | Tác dụng |
|---|---|
| Trả đủ kỳ | Điền sẵn phần kỳ hiện tại còn thiếu |
| Trả một phần kỳ | Kỳ vẫn mở và ghi còn thiếu bao nhiêu |
| Trả thêm gốc | Giảm dư nợ, không tính là đã trả kỳ |

- "Đối chiếu sao kê" (tuỳ chọn): nhập tiền lãi theo sao kê, không lớn hơn số tiền trả. Để trống thì Cairn ước tính.
- Tiền chưa đủ kỳ thì có ô "Bên cho vay xác nhận kỳ này đã đủ, dù số tiền ít hơn". Chọn ô này thì kỳ đóng, phần chênh lệch không chuyển sang kỳ sau.
- Trả dư so với kỳ: phần dư trừ vào gốc và tính là trả trước cho kỳ sau.
- Trả bằng tiền thưởng được, toàn bộ hoặc một phần (mục 6).
- Nút lưu của form nợ và cho vay luôn trong tầm nhìn khi cuộn.
- Ngày không ở tương lai. Vượt số còn nợ thì khoá nút lưu và báo số vượt.
- Trước khi lưu, form hiện: tổng tiền trả, phần gốc, phần lãi, còn nợ trước và sau, kỳ N đã đủ hay còn thiếu bao nhiêu, hạn trả tiếp theo, thay đổi của tài sản ròng.
- Có ghi chú khi trả ít hơn hoặc nhiều hơn số mỗi kỳ, trả sớm, trả muộn, hoặc trả hết nợ. Không nhập lãi theo sao kê thì luôn nhắc phần gốc và lãi là ước tính.
- **Sửa một lần trả** (nút bút chì): đổi loại khoản trả, ngày, số tiền, lãi theo sao kê; form so "Còn nợ hiện tại" với "Còn nợ sau khi sửa". Các lần trả sau được chia lại gốc và lãi.
- **Xoá một lần trả:** có hỏi lại, kèm số còn nợ sau khi xoá.
- App không theo dõi tiền mặt, nên trả nợ làm tài sản ròng **tăng** (form có cảnh báo).

**Giới hạn:** không có ô phí. Không tính lãi phạt, lãi lẻ ngày hay phí trả trước hạn.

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
- PDF gồm: tổng quan, phân bổ, từng mục tiêu, khoản chưa phân bổ, nợ và cho vay, lịch sử giao dịch (`components/report/PortfolioReport.tsx`). Không gồm bảo hiểm, tiền thưởng và kế hoạch tháng. Không còn giữ gì thì ghi "Không có tài sản đang theo dõi".
- Phần tổng quan ghi "Lãi/lỗ từ trước đến nay" và %, "Trong đó, lãi/lỗ đã thực hiện", "Lãi/lỗ đang giữ (chưa thực hiện)", vốn góp thực tế, "Số tiền đã rút khỏi danh mục" (nếu có), giá vốn còn nắm giữ, kèm ghi chú cách tính (công thức ở spec 03). Từng mục tiêu cũng vậy, với "Vốn đưa vào mục tiêu". Lãi/lỗ của từng tài sản chỉ tính trên phần đang giữ.
- Lịch sử giao dịch in tối đa 500 dòng mới nhất, dùng tên hành động như trong app, gồm cả các kỳ sổ đã đóng (`lib/reportTransactions.ts`).

## 6. Tiền thưởng và quyết toán thuế

**Code:** `BonusesSection.tsx`, `BonusDetail.tsx`, `BonusFormDialog.tsx`, `BonusUseDialog.tsx`, `BonusFunding.tsx`, `BonusYearDialogs.tsx`, `TaxSettlementDialog.tsx` (trong `app/assets/components/`), `lib/bonuses.ts`, `lib/taxSettlements.ts`.

**Dùng để:** ghi tiền thưởng ngoài lương, biết đã dùng vào đâu, còn lại bao nhiêu, và năm nay so với năm trước. Theo dõi riêng, **chưa tính vào tài sản**. Cairn không tính hay dự báo thuế.

### Khối ở Tổng quan

| Trạng thái | Hiển thị |
|---|---|
| Trống | "Ghi nhận tiền thưởng", "Nhập lịch sử những năm trước", và dòng "Quyết toán thuế qua lương" |
| Chỉ có lịch sử | Tổng thưởng của tối đa 3 năm gần nhất, nút "Bắt đầu theo dõi" |
| Đang theo dõi | "Tiền thưởng còn lại", đã nhận và đã dùng trong năm, % đã sử dụng từ khi theo dõi, nút "Ghi nhận sử dụng", tổng thưởng của năm và so sánh với năm trước, dòng thuế |

- Còn khoản thưởng "Chưa xong thuế" thì có nhắc: "Có thể gồm tiền cần giữ cho thuế".
- Quyết toán chưa đối chiếu hiện thành dòng "Chờ đối chiếu" riêng.
- "Xem chi tiết và lịch sử" mở 3 tab: Tổng quan (từng năm, so sánh tối đa 5 năm), Dòng tiền, Thuế. Desktop: dialog. Mobile: toàn màn hình.

- Mọi form trong mục này đóng ngay khi đã lưu hoặc xoá. Trong lúc đọc lại số liệu: "Đang cập nhật số liệu…". Không đọc được: "Đã lưu, nhưng chưa tải được số liệu mới." và nút "Tải lại".

### Ghi khoản thưởng

| Trường | Quy tắc |
|---|---|
| Tên | Bắt buộc, tối đa 200. Có 4 gợi ý: Thưởng Tết, Tháng 13, Hiệu suất, Thưởng dự án |
| Số tiền nhận | Số đã về tài khoản, kể cả khi công ty đã trừ thuế. Số nguyên > 0 |
| Ngày nhận | Không ở tương lai |
| Năm thưởng | Mặc định theo ngày nhận, đổi được |
| Tình trạng thuế | "Chưa xong thuế" hoặc "Đã xong". Người dùng tự chọn |
| Ghi chú | Tuỳ chọn |

- Năm đó đã có tổng nhập tay thì form hỏi: tổng đã bao gồm khoản này chưa. Phải trả lời mới lưu được, để không tính hai lần.
- Khoản thưởng đầu tiên nhận trong năm nay: lưu xong và đã có số liệu mới, app mời bắt đầu theo dõi dòng tiền. Khoản nhận năm trước thì không tự mời.
- Không xoá hoặc giảm được khoản thưởng khi tiền đó đã dùng và số dư sẽ âm. Form kể các khoản sử dụng liên quan.

### Bắt đầu theo dõi dòng tiền

- Chọn năm bắt đầu và nhập số còn lại lúc đó (tuỳ chọn). Chưa từng theo dõi: điền sẵn năm **nhận** của khoản thưởng gần nhất, chưa có khoản nào thì năm nay. Đang sửa: giữ năm đã lưu.
- Năm đang chọn bỏ khoản thưởng nào ra khỏi số dư thì form kể tên, ngày nhận, số tiền, và nói chọn năm nào để tính cả.

### Số dư và so sánh năm

- Số dư = số còn lại lúc bắt đầu theo dõi + **số tiền nhận** của các khoản thưởng từ 01/01 của năm bắt đầu − các khoản sử dụng. Thưởng nhận trước năm đó chỉ để thống kê.
- Số dư không được âm ở bất kỳ ngày nào.
- Tổng của năm và phần so sánh dùng **thực nhận sau thuế**. Năm đang chạy so với cùng kỳ năm trước. Một trong hai năm chỉ có số tổng nhập tay thì không so cùng kỳ. Năm đã xong so cả năm.
- Tổng năm nhập tay: tính sau thuế, chỉ để thống kê, không cộng vào số dư. Chuyển lại sang tính theo từng khoản được.

### Ghi nhận sử dụng

| Dùng vào | Cách ghi |
|---|---|
| Gửi tiết kiệm, mua quỹ, mua vàng, trả nợ | "Tạo giao dịch mới": ghi giao dịch (hoặc lần trả nợ) và trừ tiền thưởng cùng lúc. Trả toàn bộ, hoặc kết hợp với nguồn khác |
| Như trên | "Liên kết giao dịch đã có": giao dịch giữ nguyên, chỉ tiền thưởng giảm. Chỉ liên kết được phần chưa liên kết |
| Chi tiêu cá nhân, biếu tặng, khác | Chỉ trừ tiền thưởng. Không tạo giao dịch, không đổi tài sản |

- Gỡ liên kết: giao dịch giữ nguyên, tiền trở lại số dư thưởng. Xoá giao dịch hoặc lần trả nợ: tiền cũng trở lại, hộp xoá có ghi rõ.
- Giảm số tiền của giao dịch trả hoàn toàn bằng tiền thưởng thì phần đã dùng giảm theo. Giao dịch có hai nguồn mà số mới nhỏ hơn phần tiền thưởng thì form hỏi lại phần đó.

### Quyết toán thuế qua lương

Ghi khoản thuế của một năm mà công ty trừ vào lương hoặc hoàn qua lương. Trường: năm quyết toán (đến năm nay), hình thức ("Trừ vào lương" / "Hoàn qua lương"), số tiền, kỳ lương thực tế (hoặc "Không nhớ kỳ lương"), khoản thưởng liên quan (tuỳ chọn), ghi chú.

| Trạng thái | Nghĩa | Thu nhập tháng đó (spec 06) |
|---|---|---|
| `adjusted` "Đã cập nhật thu nhập" | Thu nhập đã nhập chưa gồm khoản này | Trừ hoặc cộng thêm |
| `included` "Đã bao gồm trong lương thực nhận" | Thu nhập đã nhập đã gồm khoản này | Giữ nguyên |
| `pending` "Chờ đối chiếu" | Tháng đó chưa có kế hoạch | Hỏi khi nhập thu nhập |
| `history` "Chỉ lưu lịch sử" | Không nhớ kỳ lương, hoặc người dùng chọn | Không đổi |

- Cairn không tự đoán `adjusted` hay `included`. Người dùng phải trả lời, và thấy thu nhập trước và sau khi lưu.
- Đổi từ `included` sang `adjusted` phải xác nhận "Thu nhập trước quyết toán", để thuế không bị trừ hai lần. App chỉ điền sẵn khi số đã lưu còn khớp với thu nhập hiện tại. Nếu không khớp, app để trống và đưa số gợi ý, người dùng phải bấm mới dùng.
- Quyết toán **không bao giờ** đổi số dư tiền thưởng.
- Gắn với một khoản thưởng thì có "Thực nhận sau thuế" = số tiền nhận − các khoản bị trừ + các khoản được hoàn. Kỳ lương chưa tới thì chưa tính. Kết quả nhỏ hơn 0 thì không lưu được.
- Không xoá hoặc chuyển tháng được khoản **hoàn** thuế `adjusted` khi bỏ nó đi làm thu nhập tháng đó âm. Form nói tháng nào thiếu và thiếu bao nhiêu; database cũng chặn. Khoản **bị trừ** thì luôn bỏ được.
- Xoá khoản thưởng: các khoản quyết toán vẫn giữ, chỉ mất liên kết. Xoá kế hoạch tháng: khoản `adjusted` và `included` của tháng đó về "Chờ đối chiếu".
- Lưu xong, tab Thuế chuyển tới năm vừa lưu và tô nền dòng đó trong chốc lát.

### API

| API | Việc |
|---|---|
| `GET/POST /api/v1/bonuses`, `PUT/DELETE …/{id}` | Khoản thưởng. `GET` trả cả tổng năm, theo dõi, sử dụng và quyết toán |
| `PUT /api/v1/bonuses/tracking` | Năm bắt đầu và số còn lại lúc đó |
| `GET/POST /api/v1/bonuses/uses`, `PUT/DELETE …/{useId}` | Khoản sử dụng. `GET` trả các giao dịch liên kết được |
| `PUT/DELETE /api/v1/bonuses/year-totals/{year}` | Tổng năm nhập tay |
| `POST /api/v1/tax-settlements`, `PUT/DELETE …/{id}` | Quyết toán thuế |
| `bonus_vnd` khi tạo giao dịch hoặc lần trả nợ | Phần trả bằng tiền thưởng |

Database từ chối thì trả 409 kèm mã, ví dụ `bonus_balance` (không đủ số dư), `bonus_year` (chưa trả lời câu hỏi tổng năm), `bonus_net` (thuế lớn hơn khoản thưởng), `tax_income_negative` (thuế lớn hơn thu nhập tháng). Giao diện có câu tiếng Việt cho từng mã.

## Chưa chắc / cần xác nhận
- Artboard chưa có màn nào của mục 6; xem trực tiếp trong prototype.
- Artboard không vẽ trang PDF, chỉ vẽ luồng xuất.

## Phát hiện khi đọc code
- Trạng thái bảo hiểm `ready` ("Đã tích lũy đủ") **không bao giờ xảy ra**: `insuranceStatus` không trả về giá trị này. Phần giao diện cho nó (`InsuranceCard.tsx`, `DesktopInsuranceDetail.tsx`) là code chết. Người đã tích lũy đủ 100% nhưng chưa đóng phí không thấy thông báo này.
- Tên file báo cáo là `allocate-report-<ngày>.pdf`, trong khi sản phẩm tên Cairn (`lib/generateReport.ts`, `app/api/v1/report/route.ts`).
