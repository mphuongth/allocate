# 06. Kế hoạch tháng

Viết theo code. Tên artboard là file `.dc.html` trong prototype.

## Quy tắc chung

- Tháng mở mặc định là tháng nghiệp vụ (giờ Việt Nam, `lib/dates`).
- Số dự kiến và số đã ghi nhận là hai số riêng. Ghi nhận tiền không làm đổi kế hoạch.
- Desktop dùng dialog. Mobile dùng bottom sheet. Riêng "Gửi tiết kiệm thay" là dialog giữa màn hình ở cả hai.
- Nhãn trong ngoặc `{khi}`: "tháng này" nếu đang xem tháng hiện tại, còn lại là "tháng M/YYYY" (`monthPhrase`).
- Số tiền đầy đủ: `8.000.000 ₫`. Số rút gọn: `8 triệu ₫` (`lib/formatters.ts`).

## 1. Màn Kế hoạch (`/planning`)

- **Điểm vào:** sidebar hoặc tab "Kế hoạch". Cảnh báo thiếu tiền ở Tổng quan mở `/planning?adjust=1`, bật luôn dialog "Điều chỉnh phân bổ".
- **Code:** `app/(app)/planning/` (`PlanningClient`, `DesktopPlanningView`, `MobilePlanningView`, `GoalPlanSection`, `PlanOverview`), `lib/planning.ts`, `features/planning/` (`planData`, `derivePlanning`, `goalPlan`, `planModel`).
- **Artboard:** `Planning`, `M-Planning`, `planOtherOpen`.
- **Layout desktop:** đầu trang có nhãn "Kế hoạch", tiêu đề "Kế hoạch Tháng", nút "Hôm nay" (chỉ khi không ở tháng hiện tại), bộ chọn tháng. Cột trái cuộn. Cột phải là thẻ "Phân bổ tháng M/YYYY" (hiện cạnh từ 1280px, nhỏ hơn thì xếp dưới).
- **Layout mobile:** thẻ "Thu nhập tháng", dải 3 số, điều chỉnh phân bổ, cảnh báo bảo hiểm, thẻ phân bổ (gập), các mục, thử thách. Khi không ở tháng hiện tại có nút "Về tháng hiện tại".

### Dữ liệu và thao tác

| Phần | Hiển thị | Thao tác |
|---|---|---|
| Tóm tắt | "Thu nhập", "Phân bổ dự kiến", "Còn lại chưa phân bổ" (đỏ khi âm), "Tỷ lệ tiết kiệm" | Sửa thu nhập, "⋯" → "Xóa kế hoạch" |
| Quyết toán thuế | Chỉ có khi tháng có khoản quyết toán qua lương (mục 3): "Chi tiết thu nhập" và câu hỏi cho khoản đang chờ | Trả lời "đã bao gồm" / "chưa bao gồm" |
| Tiến độ | "Đã góp", "Còn cần góp", thanh và %. "Các con số này được tính thế nào?" (gập) giải thích từng số | Mở/gập |
| Điều chỉnh phân bổ | "Kế hoạch đang thiếu X" khi vượt thu nhập; nếu không: "Kế hoạch cân bằng với thu nhập." hoặc "Còn X chưa phân bổ." | "Điều chỉnh phân bổ" (mục 5) |
| Cảnh báo bảo hiểm | Phí dự kiến thiếu, hạn đóng, cần thêm mỗi tháng (chỉ tháng hiện tại) | "Điều chỉnh khoản để dành", "Xem chi tiết" |
| Theo mục tiêu | Từng mục tiêu và từng khoản (mục 2) | "Quản lý khoản định kỳ" (mobile: "Quản lý"), thao tác từng dòng |
| Chi phí cố định | Tên, số tiền, trạng thái, kỳ trả nợ (chỉ đọc). Có nợ thì ghi "Gồm sinh hoạt X + trả nợ Y" | "Quản lý", menu "⋯" |
| Bảo hiểm | Thành viên, quan hệ, mặc định, tháng này, phí năm và hạn đóng | "Thêm thành viên" (mobile: "Thêm"), menu "⋯" |
| Khoản khác | Mô tả, số tiền (desktop mặc định đóng) | "Thêm khoản", sửa, xoá |
| Thẻ phân bổ | "Đầu tư & tiết kiệm", "Chi phí cố định", "Bảo hiểm", "Khoản khác", "Còn lại chưa phân bổ"; chỉ desktop có "Đã góp cho mục tiêu" | Mobile: mở/gập |
| Thử thách tiết kiệm | Xem spec 04. Hiện cả khi tháng chưa có kế hoạch | |

### Trạng thái

- **Đang tải:** skeleton (`planLoading`).
- **Lỗi:** "Không tải được kế hoạch", nút "Thử lại" (`planError`). Trước đó tự thử lại sau 1,5s và 4s, trong tối đa 15s (`lib/readPacing.ts`).
- **Chưa có kế hoạch** (API trả 404): "Chưa có kế hoạch cho {tháng}", "Nhập thu nhập để bắt đầu phân bổ.", nút "Thêm thu nhập" (`planEmpty`).
- Đổi tháng nhanh: chỉ tải sau khi dừng 300ms (`MONTH_SETTLE_MS`).
- Có cache `localStorage` 2 phút. Lưu tiền ở chỗ khác trong app thì trang tự đọc lại.

### Công thức (`features/planning/derivePlanning.ts`, `goalPlan.ts`)

- Chi phí cố định = tổng (số riêng của tháng, nếu không thì mặc định; bỏ qua = 0) + kỳ trả nợ.
- Bảo hiểm = tổng (số riêng, nếu không thì làm tròn(phí năm / 12)), trừ thành viên bị bỏ qua.
- Phân bổ dự kiến = mục tiêu + cố định + bảo hiểm + khoản khác.
- Thu nhập khả dụng = thu nhập đã nhập − thuế bị trừ + thuế được hoàn, chỉ với khoản quyết toán `adjusted` (`monthIncome`, `lib/taxSettlements.ts`). "Thu nhập" ở mọi công thức dưới đây và trên Tổng quan là số này.
- Còn lại chưa phân bổ = thu nhập − phân bổ dự kiến − tiền đã đánh dấu trong thử thách.
- Tỷ lệ tiết kiệm = làm tròn((mục tiêu + bảo hiểm + thử thách) / thu nhập × 100).
- Kế hoạch của mục tiêu = DCA của tháng (`plan_dca_amounts`) + tiết kiệm định kỳ.
- Đã góp = lệnh mua đã ghi (có số CCQ) + tiền gửi gắn kế hoạch + khoản định kỳ đã ghi nhận (không đếm hai lần) (`lib/planning.ts`).
- Còn thiếu / Còn cần góp = cộng phần thiếu của từng khoản. Góp vượt ở khoản này không bù cho khoản khác.
- % góp = (kế hoạch − còn thiếu) / kế hoạch, tối đa một số lẻ, không làm tròn lên 100% khi chưa đủ.
- Phí bảo hiểm dự kiến thiếu = phí − đã để dành − sẽ để dành đến tháng đóng (`insuranceShortfall`). Dưới 12 đồng thì bỏ qua.
- Tổng quan đọc cùng số này qua `useMonthStanding`, với `readonly=true`: không ghi gì vào kế hoạch (`lib/planDcaPreview.ts`).

### Một khoản góp thuộc tháng nào (`lib/planPeriod.ts`, cột `plan_month`)

- Mặc định là tháng của ngày giao dịch.
- Ngày giao dịch khác tháng của kế hoạch đang mở: form hỏi "Tính vào kế hoạch tháng nào?" với hai lựa chọn "theo ngày giao dịch" (chọn sẵn) và "giữ cho kế hoạch này".
- Sửa ngày thì khoản góp chuyển tháng theo, trừ khi người dùng đã chọn tháng khác tháng của ngày.
- Ghi cho tháng chưa có kế hoạch: khi lập kế hoạch tháng đó, khoản góp được tính vào nếu ngày giao dịch nằm trong tháng đó.

## 2. Dòng kế hoạch và menu

Artboard: `planMenus`, `planMenusM`.

### Mục tiêu (`GoalPlanSection.tsx`, chung cho desktop và mobile)

- Mỗi mục tiêu là một dòng gập: "Kế hoạch", "Đã góp", "Còn thiếu" (đủ rồi thì là "Trạng thái"), thanh %, "N khoản góp".
- Mục tiêu còn thiếu đứng trước và mở sẵn. Lựa chọn mở/gập được nhớ trong phiên trình duyệt, theo tháng.
- Có tiền ngoài hoặc vượt kế hoạch: "Đã góp gồm X ngoài hoặc vượt kế hoạch. Số này không bù cho khoản còn thiếu."
- "Đóng góp ngoài kế hoạch": ghi tiền cho mục tiêu mà không thuộc khoản nào.
- Mục tiêu chưa có khoản nào nằm trong nhóm gập riêng, có nút "Lập kế hoạch". Nếu chưa mục tiêu nào có khoản góp thì nhóm này mở sẵn.
- Chưa có mục tiêu nào: "Bạn muốn dành tiền cho mục tiêu nào?" với nút "Tạo mục tiêu". Form tạo mục tiêu mở ngay trên trang Kế hoạch; tạo xong, mục tiêu hiện trong nhóm trên.

### Khoản tiết kiệm định kỳ và đầu tư định kỳ (DCA)

| Trạng thái | Nút chính |
|---|---|
| "Chưa góp", "Chưa đến kỳ" (tháng tương lai) | "Ghi nhận đã gửi" (tiết kiệm) / "Ghi nhận đã mua" (DCA) |
| "Đã góp một phần" (kèm "Thiếu X") | "Ghi nhận phần còn thiếu" |
| "Đã góp đủ", "Góp vượt kế hoạch" (kèm "+X") | "Xem giao dịch" |
| "Đã gửi tiết kiệm thay" (chỉ DCA) | "Xem giao dịch" |
| "Bỏ qua {khi}" | "Khôi phục kế hoạch tháng" |
| "Đang tạm dừng" | "Tiếp tục định kỳ" |

| Menu "⋯" | Khi nào có |
|---|---|
| Góp thêm vào khoản này | Đã góp đủ hoặc vượt |
| Xem lịch sử đóng góp | Luôn có |
| Điều chỉnh riêng {khi} | Không bị bỏ qua, tạm dừng, gửi tiết kiệm thay |
| Sửa mức định kỳ | Luôn có |
| Khôi phục mức mặc định | Tháng đang có số riêng |
| Gửi tiết kiệm thay | DCA chưa góp đồng nào |
| Huỷ gửi tiết kiệm (xoá sổ) | DCA đã gửi tiết kiệm thay |
| Bỏ qua {khi} | Chưa góp đồng nào |

- Một khoản có thể ghi nhận nhiều lần trong tháng, số tiền bất kỳ.
- Khoản định kỳ chỉ được tính khi đã ghi nhận. Các tháng cũ từng được tính mà không ghi nhận nay là số dư đầu kỳ (spec 01): điều chỉnh, bỏ qua hay xoá khoản định kỳ không làm đổi số này. Ghi nhận một tháng như vậy thì form hỏi đó là tiền mới hay tiền đã có (spec 05).
- Nút ghi nhận mở form Thêm giao dịch (spec 05), điền sẵn phần còn thiếu. Form cho xem trước: dự kiến, "Đã góp trước đó", "Sau khi lưu", "Còn thiếu" hoặc "Vượt kế hoạch".
- Nhãn "Sổ đã tất toán" / "Sổ đã bị xoá" hiện khi khoản định kỳ mất liên kết sổ. Bấm để xem giải thích.

### Chi phí cố định và bảo hiểm

| Loại dòng | Menu "⋯" |
|---|---|
| Bình thường | Điều chỉnh riêng {khi}; Khôi phục mức mặc định (khi có số riêng); Bỏ qua {khi} |
| Đã bỏ qua | Tính lại {khi} |
| Trả nợ | Chỉ đọc: "Trả nợ · sửa ở Tổng quan" hoặc "Trả nợ · đã trả". Chỉ ghi "đã trả" khi tiền đã đủ cho kỳ đó (spec 04) |

- Dòng bị bỏ qua hiện 0 và gạch ngang, ở cả desktop và mobile.
- Dòng bảo hiểm ghi "Phí X/năm · hạn đóng D". Ở tháng hiện tại có thêm "Đã để dành X · hiện còn thiếu Y" và "Dự kiến thiếu Z khi đến hạn" hoặc "Dự kiến đủ khi đến hạn".

### Lưu và thông báo

- Bỏ qua chi phí cố định hoặc tiết kiệm định kỳ = lưu số riêng bằng 0. Bỏ qua bảo hiểm = thêm vào danh sách loại trừ. Bỏ qua DCA = tạo `dca-skips`, server xoá dòng chờ mua.
- Toast: "Đã bỏ qua X", "Đã khôi phục X", "Đã điều chỉnh riêng tháng M/YYYY"; lỗi "Có lỗi, vui lòng thử lại" (`usePlanningActions`).
- Toast khi ghi nhận: "Đã ghi nhận giao dịch mua", "Đã ghi nhận đóng góp", "Đã gửi X vào {sổ}".

## 3. Thu nhập và xoá kế hoạch

- **Artboard:** `planIncome`, `planIncomeM`, `planIncomeNew`, `planDelete`, `planDeleteM`.
- Trường "Thu nhập tháng (VND)". Tháng mới được điền sẵn thu nhập của kế hoạch gần nhất trước đó, có ghi rõ lấy từ tháng nào (`previous_salary_vnd`, `previous_salary_month`).
- Kế hoạch mới gồm sẵn: tiết kiệm định kỳ và DCA đang hoạt động, chi phí cố định, khoản nợ đến kỳ, bảo hiểm. "Không chép từ tháng trước: khoản khác, số tiền điều chỉnh riêng và tiền đã góp."
- Phải > 0. Desktop khoá nút Lưu. Mobile báo "Vui lòng nhập thu nhập hợp lệ".
- **Quyết toán thuế trong thu nhập** (`IncomeTax.tsx`; cách ghi khoản quyết toán ở spec 04). Số lương người dùng nhập không bị sửa ngầm.
  - "Chi tiết thu nhập": thu nhập cơ sở, từng khoản quyết toán, "Thu nhập khả dụng".
  - Khoản đang chờ: thẻ hỏi một lần thu nhập vừa nhập đã bao gồm khoản thuế chưa, kèm số sẽ có sau mỗi lựa chọn.
  - Form thu nhập hỏi lại cho từng khoản. Nhãn ô nhập đổi theo: "Thu nhập cơ sở, chưa tính quyết toán thuế" hoặc "Thu nhập thực nhận, đã gồm quyết toán thuế".
  - Đổi từ "đã bao gồm" sang "chưa bao gồm" mà app không chắc thu nhập trước quyết toán thì ô để trống, có nút "Dùng X". Không lưu được nếu thuế lớn hơn thu nhập.
  - Thuế làm kế hoạch thiếu tiền: có báo số thiếu và nút "Điều chỉnh kế hoạch".
- Xoá (`DeletePlanNote` trong `planNotes.tsx`), "Không hoàn tác được.":
  - Sẽ xoá: thu nhập đã nhập, các khoản khác, số tiền điều chỉnh riêng và các khoản đã bỏ qua. DCA chờ mua cũng bị xoá.
  - Vẫn giữ: mọi giao dịch đã ghi nhận (`plan_id` = null), sổ tiết kiệm, tài sản, các khoản định kỳ, chi phí cố định, bảo hiểm, nợ, kế hoạch tháng khác. Các khoản quyết toán thuế cũng được giữ, về trạng thái "Chờ đối chiếu".

## 4. Điều chỉnh riêng một tháng và khoản khác

- **Artboard:** `planOverride(M)`, `planOtherAdd(M)`, `planOtherEdit(M)`.
- "Điều chỉnh riêng tháng M/YYYY": dùng cho chi phí cố định, tiết kiệm định kỳ, DCA, bảo hiểm. Chỉ đổi số dự kiến của tháng đó, giao dịch đã ghi nhận giữ nguyên.
- Phải > 0 (muốn bằng 0 thì dùng "Bỏ qua"). Có nút "Mặc định: X".
- Khoản khác: "Mô tả", "Số tiền (VND)". Chỉ tính trong tháng đang xem. Mobile báo "Vui lòng nhập mô tả", "Vui lòng nhập số tiền hợp lệ". Xoá: nút thùng rác trên từng dòng, có hỏi lại "Xoá khoản chi?" (`useDeleteOtherExpense.tsx`).

## 5. Điều chỉnh phân bổ

- **Code:** `AdjustAllocation.tsx`, `adjustActions.ts`, `features/planning/adjustModel.ts`.
- Đổi được: "Tiết kiệm định kỳ", "Đầu tư định kỳ (DCA)", "Khoản khác trong tháng". Khoản đã góp đủ chỉ có thể tăng. Không đặt thấp hơn số đã góp.
- Không đổi ở đây: chi phí cố định, trả nợ, khoản dự phòng bảo hiểm, thử thách tiết kiệm. App không tự cắt các khoản này.
- Nút nhanh khi đang thiếu: "Giảm đều cả nhóm X", "Giảm đủ X" trên một dòng.
- "Áp dụng cho":

| Lựa chọn | Tác dụng |
|---|---|
| "Chỉ tháng M/YYYY" | Đổi số riêng của tháng. Đặt 0 = bỏ qua khoản định kỳ, hoặc xoá khoản khác |
| "Từ tháng M/YYYY trở đi" | Đổi mức định kỳ từ tháng đó (phải > 0). Tháng trước và tháng sau đã có số riêng giữ nguyên. Khoản khác chỉ đổi trong tháng. Chỉ có ở tháng hiện tại và tương lai |

- Tóm tắt: "Đã phân bổ trước", "Sau điều chỉnh", rồi "Còn cần cân đối X", "Kế hoạch đã cân bằng" hoặc "Cân bằng, còn dư X".
- "Xác nhận điều chỉnh" lưu lần lượt từng khoản. Một khoản lỗi thì trả lại các khoản trước: "Chưa lưu được. Các khoản giữ nguyên như trước." Lưu xong có nút "Hoàn tác" trong 10 giây.

## 6. Quản lý khoản định kỳ

- **Artboard:** `planRSList`, `planRSAdd`, `planRSEdit`, `planRSDelete`, `planRSState` (mỗi cái có bản `M`).
- **Code:** `RecurringManager.tsx`, `RecurringSavingForm.tsx`, `DcaPlanForm.tsx`, `RecurringOffDialog.tsx`, `features/planning/recurringList.ts`, `lib/recurringPeriods.ts`, `app/api/v1/recurring-savings/`, `app/api/v1/dca-plans/`, `app/api/v1/recurring-off/`.
- Hai tab: "Tiết kiệm" và "Đầu tư (DCA)". Trên cùng: "Tổng mức mặc định" và "Kế hoạch tháng M/YYYY". Từ 5 khoản có lọc theo mục tiêu và trạng thái.
- Mỗi khoản: tên, trạng thái, Mục tiêu, Nơi gửi, Mặc định (kèm mức mới nếu đổi từ tháng sau), số tháng đang xem nếu khác mặc định, Thời gian.

### Vòng đời

| Thao tác | Quy tắc |
|---|---|
| Tạm dừng | "Tạm dừng từ tháng". Khoản nghỉ cho đến khi bấm "Tiếp tục" |
| Kết thúc | "Kết thúc từ tháng". Từ đó không còn trong kế hoạch |
| Tiếp tục | "Tiếp tục từ tháng". Các tháng đã nghỉ vẫn để trống |
| "Xóa" | Chỉ có khi chưa ghi nhận tiền nào. Khoản biến khỏi mọi tháng |

- Trạng thái: "Đang hoạt động", "Chưa bắt đầu", "Đang tạm dừng", "Đã kết thúc".
- Tháng tạm dừng hoặc kết thúc sớm nhất là tháng sau lần ghi nhận cuối ("Sớm nhất là …"). Server cũng chặn: 409 `month_recorded`.
- "Đã ghi nhận" gồm cả khoản gửi cũ không ghi tên khoản định kỳ, nhận ra theo tháng, mục tiêu và số tiền (`savingPeriods.ts`). Hai khoản định kỳ cùng mục tiêu và số tiền mà chỉ có một khoản gửi thì chỉ một khoản được coi là đã ghi nhận.
- Giao dịch, sổ tiết kiệm và tiến độ đã ghi nhận giữ nguyên.

### Form tiết kiệm

- Trường: Mục tiêu; Cách gửi (ẩn nếu mục tiêu không có sổ phù hợp); Tên khoản tiết kiệm; Ngân hàng / sản phẩm (tuỳ chọn); Số tiền hàng tháng (VND); Tháng bắt đầu; "Không có tháng kết thúc" hoặc Tháng cuối cùng.
- Cách gửi: "Mở khoản gửi mới mỗi lần", "Nạp thêm vào sổ tích luỹ", "Để dành, gộp khi sổ đáo hạn".
- Đổi số tiền khi sửa: chọn "Từ tháng M/YYYY" hoặc "Mọi tháng". Tháng đã ghi nhận hoặc đã có số riêng không đổi.
- Tháng bắt đầu nằm trong quá khứ hoặc bỏ trống: áp dụng cả tháng đã qua, form có ghi "Áp dụng hồi tố".
- Validation: "Cần nhập tên", "Cần nhập số tiền". Server từ chối mục tiêu đã lưu trữ và sổ không hợp lệ.
- Ghi nhận vào sổ tích luỹ: `POST /api/v1/recurring-savings/{id}/topup` (một RPC, không đếm hai lần, cần lãi suất).

### Form DCA

- Trường: Mục tiêu; Quỹ (chỉ quỹ chưa có DCA; hết quỹ thì có nút "Thêm quỹ" sang `/funds`); Số tiền hàng tháng (VND); tháng bắt đầu (không đổi được khi sửa); tháng cuối cùng. Đổi số tiền cũng chọn từ tháng nào.
- Validation: "Cần chọn quỹ", "Cần nhập số tiền", "Cần chọn tháng bắt đầu", "Tháng cuối cùng phải từ tháng bắt đầu trở đi".
- Bật, sửa hoặc tắt DCA ở màn Quỹ đầu tư (spec 07) đổi cùng dữ liệu này, tính từ tháng hiện tại.

## 7. Quản lý chi phí cố định

- **Artboard:** `planFEList`, `planFEAdd`, `planFEEdit`, `planFEDelete` (có bản `M`).
- Trường: Tên Chi phí; Danh mục (Nhà ở, Ăn uống, "Điện nước, tiện ích", Đi lại, Bảo hiểm, Cha mẹ, Giáo dục, Dịch vụ thuê bao, Khác); Số tiền (VND); Hiệu lực từ / đến (tùy chọn).
- Validation: "Tên chi phí là bắt buộc.", "Danh mục là bắt buộc.", "Số tiền phải lớn hơn 0.".

## 8. Gửi tiết kiệm thay DCA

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
| `GET /api/v1/monthly-plans?month&year&full=true` | Tải kế hoạch. Gọi RPC `seed_and_sync_plan_dca` trước; lỗi bất kỳ phần nào → 500. Thêm `readonly=true` thì chỉ đọc. Trả cả `tax_settlements` của tháng |
| `POST /api/v1/monthly-plans`, `PUT/DELETE /[id]` | Thu nhập, xoá. Trùng tháng → 409. `PUT` nhận `tax_statuses`: câu trả lời cho từng khoản quyết toán, lưu cùng lúc với thu nhập (RPC `set_plan_income`) |
| `/[id]/other-expenses[/{expenseId}]` | Khoản khác |
| Route số riêng (`fixed-expense-overrides`, `recurring-saving-overrides`, `insurance-overrides`, `dca-amounts`), `excluded-insurance`, `dca-skips`, `dca-skips/park` | Theo từng dòng (dưới `/monthly-plans/[id]`) |
| `/api/v1/fixed-expenses` | Quản lý chi phí cố định |
| `/api/v1/recurring-savings` | Tiết kiệm định kỳ. `periods=true` trả thêm các đợt nghỉ và tháng ghi nhận cuối |
| `GET /api/v1/dca-plans`, `PUT/DELETE /[fundId]` | DCA. Xoá khi đã có lệnh mua → 409 `has_records` |
| `POST /api/v1/recurring-off` | Tạm dừng, kết thúc, tiếp tục (`pause`, `end`, `resume`) |
| `GET /api/v1/banks` | Danh sách ngân hàng |
| `/api/v1/savings-challenges` | Thử thách |

## Chưa chắc / cần xác nhận

- Modal "Thêm thành viên" bảo hiểm thuộc spec 04, không vẽ ở đây.
- Prototype dùng dữ liệu giả; số trong thẻ "Đã góp" chỉ để minh hoạ.

## Phát hiện khi đọc code

1. Lỗi server hiện nguyên văn tiếng Anh trên giao diện tiếng Việt: form chi phí cố định (`FixedExpenseManager.tsx`, `setFormError(error || …)`), ví dụ `"Active from" must be before "Active until".` (`lib/effectiveRange.ts`). Form tiết kiệm định kỳ, form DCA, "Gửi tiết kiệm thay", và sheet thu nhập, khoản khác trên mobile cũng hiện `error` của server.
2. "Gửi tiết kiệm thay": dòng "Đáo hạn" hiện ngày dạng ISO `YYYY-MM-DD`, khác định dạng ngày ở chỗ khác.
3. ~~Dòng bị bỏ qua: desktop hiện số tiền, mobile hiện 0.~~ Đã sửa: hai giao diện hiện cùng một số.
4. ~~Không xoá được "Khoản khác" trên giao diện.~~ Đã sửa ở #948 (issue #944), cả desktop và mobile.
5. Xoá kế hoạch rồi lập lại cùng tháng: giao dịch đã góp trước đó không được tính lại vào kế hoạch mới. Khi `plan_id` về null, trigger `keep_plan_month` xoá luôn `plan_month`, nên không còn gì để nhận lại (`supabase/migrations/20261230000003_contribution_period.sql`).
6. Mobile, chi phí cố định và bảo hiểm đã có số riêng: nút "Mặc định: X" hiện số riêng của tháng, không phải mức mặc định (`openOverrideFE`, `openOverrideIns` trong `MobilePlanningView.tsx`). Desktop đúng.
7. Xoá kế hoạch hiện hai toast: "Đã xóa bản ghi lương …" (`PlanningClient.tsx`) và "Đã xoá kế hoạch …" (từng giao diện).
8. Thanh "Đã góp cho mục tiêu" ở thẻ phân bổ desktop tính đã góp / kế hoạch, nên khoản góp vượt che khoản còn thiếu. Thanh ở phần tóm tắt cộng theo từng khoản. Hai thanh có thể lệch nhau.
9. Phần giải thích ghi "Còn lại: thu nhập trừ tổng phân bổ", nhưng số này còn trừ tiền thử thách.
10. Hộp xoá "Khoản khác" luôn ghi "kế hoạch tháng này", kể cả khi đang xem tháng khác.
11. Form thu nhập: sửa số lương rồi mới đổi câu trả lời về quyết toán thì số vừa gõ bị thay bằng số tính từ lương đã lưu (`choose` trong `IncomeTax.tsx`). Số mới hiện ngay trong ô, nhưng nếu không để ý có thể lưu sai thu nhập.
