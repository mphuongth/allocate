# 05. Giao dịch, bán/rút và đáo hạn

Spec viết từ code. Tên artboard là file `.dc.html` trong prototype. Artboard mobile có tiền tố `M-`.

## Quy tắc chung

- Ngày nghiệp vụ theo giờ Việt Nam (`todayIso()`, `lib/dates`).
- Desktop dùng dialog. Mobile dùng bottom sheet (tấm trượt từ dưới lên).
- "Sổ" = khoản gửi ngân hàng. "Sổ tích luỹ" = sổ nạp thêm nhiều lần (có `deposit_group_id`).

## 1. Thêm / sửa giao dịch

- **Điểm vào:** nút "+" trên tab mobile, nút "Thêm" trong sổ giao dịch, dashboard, trang Kế hoạch (chỉ nạp, hoặc "ghi nhận" khoản định kỳ).
- **Code:** `app/assets/components/AddTransactionSheet.tsx`, `addTransactionModel.ts`.
- **Layout:** dialog rộng 520; mobile sheet cao 90dvh. Nút ở chân luôn ghim.
- **Tiêu đề:** "Thêm giao dịch" / "Sửa giao dịch" / "Ghi nhận khoản định kỳ".
- **Artboard:** `AddTx`, `M-AddTx`, `txAddBank`, `txAddAccum`, `txAddGold`, `txAddNewFund`, `txAddRecord`, `txAddError`, `txAddNoHolding`, `txEdit`.

### Trường chung (theo thứ tự)

1. Loại tài sản: Quỹ đầu tư / Ngân hàng / Vàng. Không có cổ phiếu, không có tiền mặt.
2. Giao dịch: Mua|Bán (quỹ, vàng), Gửi|Rút (ngân hàng). Ẩn khi sửa hoặc khi chỉ nạp.
3. Mục tiêu: chỉ khi mua. Mặc định "Chưa phân bổ". Mục tiêu đã hoàn thành không chọn được.
4. Trường theo loại.
5. Ngày (mặc định hôm nay), Ghi chú.

### Quỹ

- Chọn quỹ, Số tiền, NAV, Số CCQ (tự tính).
- CCQ = số tiền / NAV (2 số lẻ). Nếu gõ CCQ: số tiền = làm tròn(CCQ × NAV).
- "Thêm quỹ đầu tư khác…": Mã quỹ, Loại quỹ, hoặc "Quỹ khác, tự nhập mã…" (cần NAV). Tạo quỹ bằng `POST /api/funds` rồi mới ghi giao dịch. Thử lại thì dùng lại quỹ đã tạo. Trùng mã trả 409.

### Ngân hàng

- "Gửi vào": chỉ hiện khi mục tiêu có sổ tích luỹ. Có 1 sổ mở → chọn sẵn. 0 sổ → mở sổ mới. Nhiều hơn 1 → không chọn sẵn.
- Sổ đang khoá nạp: hiện số ngày còn lại và nút "Mở sổ kế nhiệm".
- Ngân hàng, Loại tiết kiệm (Có kỳ hạn / Tích luỹ / Không kỳ hạn), Số tiền, Lãi suất, Ngày đáo hạn.
- Có kỳ hạn: thêm "Quỹ đầu tư nhận tiền (khi không gửi lại)". Mặc định là quỹ DCA của mục tiêu.
- Tích luỹ: thêm "Ngừng nhận nạp trước đáo hạn (ngày)".
- Lãi ước tính = làm tròn(số tiền × lãi% × số ngày / 365).
- Nạp vào sổ có sẵn: chỉ cần số tiền và lãi suất (`tops_up_deposit_id`).

### Vàng

- Thương hiệu (PNJ, DOJI, SJC, Bảo Tín), Đơn vị (Chỉ/Lượng), Số lượng, Giá, Tổng tiền.
- Lưu theo chỉ. 1 lượng = 10 chỉ. Đổi đơn vị thì giá tự đổi.

### Khoản định kỳ

- Số tiền khớp khoản định kỳ thì form báo: khoản này được tính là khoản đó của tháng.
- Ghi nhận vào sổ liên kết: `POST /api/v1/recurring-savings/{id}/topup`.
- Sổ mới lớn hơn khoản định kỳ: gộp phần định kỳ vào (`folds_recurring_saving_id`).
- Lần ghi trước được dùng để điền sẵn ngân hàng, lãi suất, kỳ hạn.

### Kiểm tra dữ liệu

| Lỗi | Thông báo |
|---|---|
| Thiếu quỹ | Vui lòng chọn quỹ đầu tư. |
| Thiếu số tiền | Vui lòng nhập số tiền. |
| Thiếu ngân hàng | Vui lòng chọn ngân hàng. |
| Kỳ hạn thiếu lãi suất | Vui lòng nhập lãi suất. |
| Thiếu ngày đáo hạn | Vui lòng nhập ngày đáo hạn. |
| Đáo hạn ≤ ngày gửi | Ngày đáo hạn phải sau ngày gửi. |

Vàng thiếu số lượng/giá, bán thiếu khoản, thiếu ngày cũng có lỗi riêng. Sổ cũ không có ngân hàng vẫn lưu được khi sửa.

- **Trạng thái:** đang tải, lỗi (có "Thử lại"), không có khoản để bán, sửa bản ghi đã bị xoá (đóng form, báo toast).
- **API:** `POST /api/v1/investment-transactions`, `PUT /api/v1/investment-transactions/[id]`.

## 2. Bán / rút

- **Hai đường:** (a) tab Bán/Rút trong form thêm; (b) `SellWithdrawSheet.tsx` mở từ mục tiêu hoặc dashboard (desktop 480, mobile sheet).
- **Artboard:** `txAddSellFund/Bank/Gold` (và `M-`), `txSell`, `M-txSell`, `txSellDone`.

| Loại | Nhập | Cách tính |
|---|---|---|
| Quỹ | Số tiền hoặc CCQ | Thuế = làm tròn(gross × 0,1%). Thực nhận điền sẵn = gross − thuế. Giá vốn theo tỷ lệ. |
| Ngân hàng | Gốc muốn rút, Thực nhận (bắt buộc) | Điền sẵn = gốc + lãi dồn × (gốc rút / gốc hiện tại). Lãi = thực nhận − gốc. |
| Vàng | Số lượng (chỉ), Giá mỗi chỉ | Tiền = số lượng × giá. Giá vốn theo tỷ lệ. |

- Bán từ form thêm chỉ có quỹ, ngân hàng, vàng. Không bán được cổ phiếu.
- Luôn cảnh báo: app không theo dõi tiền mặt nên tài sản ròng giảm. Rút ngân hàng có cảnh báo mất lãi.
- Thời gian tiền về: quỹ T+3; loại khác 1 ngày (trong sheet).
- Nút bị khoá khi thiếu dữ liệu hoặc vượt số dư. Nhãn nút nói lý do.
- Khi mở từ mục tiêu có tuỳ chọn "tính vào tiến độ" (`affects_progress`). Tắt đi: tài sản ròng vẫn trừ, thanh tiến độ không trừ (`lib/dashboardOverview.ts`).
- **API:** `POST /api/v1/investment-transactions` (`transaction_type: withdrawal`, `parent_transaction_id` hoặc `fund_id`). Sổ tích luỹ: `POST /[id]/withdraw-book`.

## 3. Sổ giao dịch (ledger)

- **Điểm vào:** menu/tab "Giao dịch". Là overlay (lớp phủ), không có route riêng.
- **Code:** `TransactionLedgerSheet.tsx`. Desktop dialog rộng 880; mobile sheet.
- **Artboard:** `Ledger`, `M-Ledger`, `txLedgerEmpty`, `txLedgerLoading`, `txLedgerError`.
- **Lọc:** Tài sản (quỹ, ngân hàng, cổ phiếu, vàng), Mục tiêu (gồm "Chưa gán"), Từ, Đến. Có Reset.
- **Cột:** Ngày, Giao dịch, Tài sản, Mục tiêu, Số tiền, Sửa/Xoá. 20 dòng/trang.
- **Nhãn loại** (`features/dashboard/transactionUtils.ts`, `txKind`): Đầu tư; Rút tiền; Chờ gộp (`held_for_merge`); Đã gộp (`consumed_by_inv_id`).
- **Trạng thái:** đang tải; lỗi + Thử lại; trống (có nút Dán từ Excel và Thêm); không khớp bộ lọc.
- **API:** `GET /api/v1/investment-transactions` (page, limit tối đa 1000, asset_type, goal_id, unassigned, from_date, to_date).

### Chi tiết, sửa, xoá

- **Chi tiết** (`txDetail`, rộng 420): ngày, mục tiêu, giá, số đơn vị, lãi suất, đáo hạn, ghi chú, nút Xoá/Sửa. Mở từ hoạt động gần đây.
- **Sửa khoản rút** (`txEditWithdraw`): chỉ sửa số tiền thực nhận, ngày, ghi chú, tính vào tiến độ. Gốc đã rút giữ nguyên.
- **Dòng Chờ gộp / Đã gộp:** không sửa được.
- **Cổ phiếu** (`txEditStock`): form riêng trong ledger. Lỗi: số tiền phải > 0, bắt buộc ngày.
- **Loại khác:** mở form thêm ở chế độ sửa.
- **Sửa từ khoản nắm giữ** (`EditHoldingSheet`, `txEditPicker`): nhiều giao dịch thì chọn 1.
- **Xoá** (`txDeleteConfirm`): hỏi xác nhận. Nếu sổ có khoản định kỳ liên kết thì cảnh báo bỏ liên kết.
- **Bị từ chối xoá** (`txDeleteRefused`): ví dụ còn khoản rút, đang là đích gộp, có lịch sử tái tục, là gốc của sổ tích luỹ.

### Lịch sử một quỹ

`TransactionHistorySheet.tsx` (`M-txHistory`): giá trị hiện tại, lãi/lỗ, đã đầu tư, số CCQ, NAV, danh sách lần mua, nút thêm giao dịch.

## 4. Dán từ Excel

- **Code:** `ImportForm.tsx`, `lib/parseExcelPaste.ts`. Modal rộng 640.
- **Artboard:** `txImport`, `M-txImport`.
- **Bước:** chọn loại (quỹ/ngân hàng/vàng) → quỹ, mục tiêu → tải file mẫu hoặc dán → gán cột → xem trước → "Nhập {n} giao dịch".

| Loại | Cột (in đậm = bắt buộc) |
|---|---|
| Quỹ | **Ngày, Số tiền, NAV, CCQ** |
| Ngân hàng | **Ngày, Số tiền**, Lãi suất, Đáo hạn, Ghi chú |
| Vàng | **Ngày, Số tiền, Giá, Số lượng**, Nơi mua |

- Ngày: d/m/y, m/y (lấy ngày 1) hoặc ISO. Không nhận ngày tương lai.
- Số: kiểu Việt hoặc Anh. Số tiền, giá, số lượng lệch quá 5% thì báo lỗi.
- Đáo hạn phải đủ ngày và sau ngày gửi. Có đáo hạn mà thiếu lãi suất là lỗi.
- Trùng = cùng ngày, số tiền (làm tròn), số đơn vị (4 số lẻ). Dòng trùng không được tích sẵn.
- **API:** `POST /api/v1/investment-transactions/batch`, tối đa 500 dòng.

## 5. Gán vào mục tiêu

- **Code:** `AssignGoalSheet`, mở từ phần "Chưa phân bổ". **Artboard:** `txAssign`, `M-txAssign`, `txAssignDone`.
- Chọn mục tiêu (thấy số còn lại, %). "Xác nhận gán". Báo "Đã gán vào …" rồi tự đóng sau 1,5 giây.
- **API:** `PUT /[id]/assign`; gán nhiều: `POST /api/v1/investment-transactions/assign` (409 nếu khoản đã được chuyển).

## 6. Gửi tiết kiệm thay DCA (park)

- **Điểm vào:** dòng DCA trên trang Kế hoạch. **Code:** `ParkDcaSheet.tsx`, `useParkDca.tsx`. **Artboard:** `txParkDca`, `M-txParkDca`.
- Trường: ngân hàng, gộp thêm DCA cùng mục tiêu, số tiền, lãi suất, kỳ hạn (mặc định 6 tháng), ngày gửi.
- Nút chỉ bật khi số tiền, lãi suất, kỳ hạn > 0 và có ngày.
- **API:** `POST /api/v1/monthly-plans/{planId}/dca-skips/park` (RPC `park_dca_lines_in_deposit`). Bỏ park thì sổ bị xoá, dòng DCA chờ mua lại.

## 7. Sổ kế nhiệm

- Dùng khi sổ tích luỹ đang khoá nạp. **Code:** `SuccessorBookSheet`. **Artboard:** `txSuccessor`.
- Trường: số tiền nạp, ngày nạp, đáo hạn sổ mới, lãi suất, khoá nạp.
- Nếu sổ cũ vẫn nhận nạp vào ngày đó: đề nghị "Ghi thành nạp thêm vào sổ cũ".
- **API:** `POST /[id]/successor`; huỷ: `DELETE /[id]/successor`.

## 8. Xử lý đáo hạn

- **Điểm vào:** thẻ "Cần xử lý" trên dashboard (`MaturityActionCard`), chi tiết mục tiêu.
- **Code:** `MaturityResolveSheet.tsx` (mobile), `MaturityResolveModal` (desktop, 460), `maturityResolve*.tsx`, `lib/maturity.ts`, `lib/mergeEligibility.ts`.
- **Thẻ nhắc:** hiện khi còn ≤ 7 ngày hoặc đã quá hạn. Sổ đáo hạn sát nhau có nút "Gộp lại".
- **Gợi ý:** nhập lãi 12 tháng hiện tại. Lãi ≥ ngưỡng (mặc định 8%, đổi trong Cài đặt) → tái tục; thấp hơn → chuyển quỹ (`lib/renewThreshold.ts`).

### Các cách xử lý

| Cách | Điều kiện | Gốc kỳ mới / kết quả | Artboard |
|---|---|---|---|
| Tái tục gốc + lãi (mặc định) | | gốc + lãi | `txMaturityRenew` |
| Tái tục chỉ gốc | | gốc; lãi ra ngoài | `txMaturityPrincipal` |
| Đổi số tiền / kỳ hạn | | số bạn nhập | `txMaturityChange` |
| Tất toán & gửi lại (gộp) | có khoản định kỳ, sổ khác hoặc ví chờ gộp | tổng gửi lại + sổ gộp + ví chờ | `txMaturityCombine` |
| Chuyển sang quỹ | không áp dụng cho sổ tích luỹ | mua quỹ, vẫn thuộc mục tiêu | `txMaturityMove`, `txMaturityMoveMany`, `txMaturityMoveDone` |
| Rút / để dành gộp | | rút ra ví, hoặc giữ chờ gộp | `txMaturityWithdraw`, `txMaturityCash`, `txMaturityHeld` |
| Đã hẹn sổ kế nhiệm | thay toàn bộ form | gộp vào sổ kế nhiệm, hoặc huỷ bàn giao | `txMergeSuccessor` |

Mobile có `M-` cho Renew, Combine, Move, Withdraw. Khác: `txMaturityDone`, `txMaturityTooEarly`.

### Quy tắc

- Ngày đáo hạn mới = đáo hạn cũ + kỳ hạn (tháng). Sửa được. Phải sau đáo hạn cũ.
- **Quá sớm:** chưa đáo hạn và còn > 1 ngày thì khoá tái tục và chuyển quỹ.
- **Gộp sổ khác:** ngân hàng, không phải sổ tích luỹ, còn gốc, cùng mục tiêu, cùng loại tiền, không thế chấp, lệch đáo hạn trong cửa sổ (mặc định 7 ngày). Chỉ lỗi "ngoài cửa sổ" được "Gộp sớm?". Nhập số tiền thực nhận cho từng sổ.
- **Để dành gộp:** chỉ đề nghị khi có sổ cùng mục tiêu đáo hạn sau, trong cửa sổ. Tiền không rời mục tiêu.
- **Sổ tích luỹ:** có ô "Tiếp tục là sổ tích luỹ".
- **Rút ra ví:** đóng form này và mở `SellWithdrawSheet` điền sẵn.
- **Chuyển quỹ:** CCQ ước tính theo NAV hiện tại (2 số lẻ). Khi lệnh khớp phải sửa lại. Thẻ "Cần xử lý" nhắc cập nhật.

### API

| Việc | API |
|---|---|
| Tái tục sổ kỳ hạn | `POST /[id]/renew` (RPC `renew_term_deposit`, `_with_merge`) |
| Tái tục sổ tích luỹ | `POST /[id]/collapse` |
| Chuyển quỹ | `POST /[id]/move-to-fund` (RPC `move_deposit_to_fund` / `_funds`); `GET /[id]/parked-lines` |
| Để dành gộp | `POST /api/v1/investment-transactions` với `held_for_merge` |
| Sổ kế nhiệm | `GET/POST /[id]/merge-successor` |

## Chưa chắc / cần xác nhận

- Prototype mô phỏng từ code, chưa so từng pixel với app đang chạy. Số tiền trong mẫu là giả, không phải kết quả tính chính xác.
- Các dialog mở từ Ledger được vẽ trên nền "Tổng quan" để đơn giản.
- Vàng bán trong `SellWithdrawSheet` ghi "1 ngày làm việc", form thêm ghi "1–2 ngày làm việc" (chuỗi `settlementGold`). Cần xác nhận câu nào đúng.
- Chưa kiểm tra `MaturityResolveModal` (desktop) có giống sheet mobile ở mọi trạng thái.

## Phát hiện khi đọc code

Chỉ đọc code, chưa chạy lại trên app.

1. **Chia nhiều quỹ: tổng lệch vẫn gửi được.** Form cảnh báo "Tổng các quỹ khác tiền thực nhận" (`maturityResolveMoveToFund.tsx:149,176`), nhưng nút vẫn bật vì `legsReady` không so tổng (`MaturityResolveSheet.tsx:349`). Request chỉ gửi từng phần, nên số ghi vào sổ là tổng các quỹ, không phải "Tiền thực nhận". Rủi ro: sai tiền.
2. **Ghi chú bị mất khi gửi sổ mới có chọn ngân hàng.** `notes: form.selectedBankName || note` (`addTransactionModel.ts:359`, và dòng 305 khi sửa). Người dùng gõ ghi chú nhưng tên ngân hàng ghi đè.
3. **Lỗi từ server hiện tiếng Anh** trong giao diện tiếng Việt (form hiển thị thẳng `body.error`, ví dụ "Investment date cannot be in the future.").
4. **Ngày đáo hạn trong park DCA hiện dạng `2027-06-23`** (`ParkDcaSheet.tsx:204`), khác định dạng dd/mm/yyyy ở nơi khác.
5. Nhiều chuỗi trong các sheet viết cứng theo `isVi`, không nằm trong `messages/vi.json`. Khó dịch và khó kiểm thử.

Gợi ý kiểm thử trước: mục 1 và 2 (viết unit/component test đỏ trước khi sửa).
