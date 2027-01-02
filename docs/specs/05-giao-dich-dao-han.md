# 05. Giao dịch, bán/rút và đáo hạn

Spec viết từ code. Tên artboard là file `.dc.html` trong prototype. Artboard mobile có tiền tố `M-`.

## Quy tắc chung

- Ngày nghiệp vụ theo giờ Việt Nam (`todayIso()`, `lib/dates`).
- Desktop dùng dialog. Mobile dùng bottom sheet (tấm trượt từ dưới lên).
- "Sổ" = khoản gửi ngân hàng. "Sổ tích luỹ" = sổ nạp thêm nhiều lần (có `deposit_group_id`).

## 1. Thêm / sửa giao dịch

- **Điểm vào:** nút "+" trên tab mobile, nút "Thêm" trong sổ giao dịch, dashboard, chi tiết mục tiêu, trang Kế hoạch (chỉ nạp, hoặc "ghi nhận" một khoản của kế hoạch).
- **Code:** `app/assets/components/AddTransactionSheet.tsx`, `addTransactionModel.ts`, `addTransactionForms.tsx`, `tradeUi.tsx`, `AssetPicker.tsx`, `lib/trade.ts`.
- **Layout:** dialog rộng 560; mobile sheet cao 90dvh. Chân form luôn ghim: kết quả (ví dụ "Tổng thanh toán"), nút "Chi tiết", phần còn thiếu và nút lưu.
- **Tiêu đề:** theo việc đang làm: "Ghi nhận mua quỹ", "Ghi nhận bán vàng", "Ghi nhận gửi tiền", "Sửa giao dịch", "Ghi nhận khoản định kỳ", "Ghi nhận giao dịch mua" (DCA trong kế hoạch).
- **Artboard:** `AddTx`, `M-AddTx`, `txAddBank`, `txAddAccum`, `txAddGold`, `txAddNewFund`, `txAddRecord`, `txAddError`, `txAddNoHolding`, `txEdit`.
- **Bạn nhập / Tự tính:** mỗi ô số có nhãn cho biết số đó do người dùng gõ hay do app tính.
- **Đóng form:** đã nhập dở mà bấm ✕, Escape hoặc ra ngoài thì hỏi "Bỏ những gì vừa nhập?". Nút "Huỷ" không hỏi.
- **Lưu xong:** toast "Đã lưu giao dịch" có "Hoàn tác" trong 8 giây (`savedToast.ts`). Hoàn tác xoá giao dịch vừa tạo; nếu là lần chuyển tài sản thì xoá cả hai phía. Sửa giao dịch không có hoàn tác.
- **Mở từ mục Tiền thưởng:** form có thêm phần "Nguồn tiền" (toàn bộ từ tiền thưởng, hoặc kết hợp nguồn khác). Sửa một giao dịch đã trả bằng tiền thưởng thì form cũng hiện phần này (spec 04).

### Trường chung (theo thứ tự)

1. Loại tài sản: Quỹ đầu tư / Ngân hàng / Vàng. Không có cổ phiếu, không có tiền mặt.
2. Giao dịch: Mua|Bán (quỹ, vàng), Gửi|Rút (ngân hàng). Ẩn khi sửa hoặc khi chỉ nạp.
3. Mục tiêu: chỉ khi mua. Mặc định "Chưa phân bổ". Mục tiêu đã hoàn thành không chọn được.
4. Trường theo loại.
5. Ngày giao dịch (mặc định hôm nay). Ghi chú nằm sau "+ Ghi chú (không bắt buộc)"; mua vàng không có ô này.

### Quỹ

- Chọn quỹ: ô tìm theo tên, mã, mục tiêu. Nhóm đang có đứng trước; chọn phần của một mục tiêu thì mục tiêu đó được chọn theo.
- Số tiền mua, NAV giao dịch (ETF: giá mua), Số CCQ nhận được, Phí mua.
- CCQ = số tiền / NAV, theo quy tắc của quỹ. Nếu chỉ gõ CCQ và NAV: số tiền = làm tròn(CCQ × NAV).
- Số người dùng gõ được giữ nguyên. CCQ gõ vào lệch với số tính ra thì chỉ nhắc đối chiếu, có link "Tính lại từ số tiền".
- **Phí:** có phí thì hỏi "Phí mua được trả thế nào?". "Trả thêm ngoài số tiền mua" (mặc định): cộng vào tổng thanh toán. "Đã nằm trong số tiền mua": trừ phí trước khi tính CCQ. `amount_vnd` lưu tổng đã trả, gồm phí; `fee_vnd` lưu riêng phí.
- **Trạng thái NAV:** NAV điền sẵn là NAV tham chiếu, kèm ngày Cairn ghi nhận, chưa phải NAV khớp lệnh. Gõ NAV khác, hoặc tích "Đây là NAV khớp lệnh ghi trên xác nhận", thì là NAV theo xác nhận.
- CCQ là **ước tính** (`units_estimated`) khi NAV chưa xác nhận và CCQ không phải do người dùng gõ. Thẻ "Cần xử lý" nhắc cập nhật trong 7 ngày kể từ ngày mua (`lib/depositMove.ts`).
- "Thêm quỹ đầu tư khác…": Mã quỹ, Loại quỹ, hoặc "Quỹ khác, tự nhập mã…" (cần NAV). Tạo quỹ bằng `POST /api/funds` rồi mới ghi giao dịch. Thử lại thì dùng lại quỹ đã tạo. Trùng mã trả 409.

**Quy tắc số CCQ** (`lib/fundUnits.ts`)

| Quỹ | Số CCQ tự tính | Nguồn |
|---|---|---|
| ETF | Đơn vị nguyên, bỏ phần lẻ | Giao dịch theo đơn vị nguyên |
| SSISCA | 2 số lẻ, làm tròn xuống | Theo quỹ |
| Mã bắt đầu bằng VCBF | 2 số lẻ, làm tròn xuống | Theo công ty quản lý quỹ |
| Quỹ khác | 2 số lẻ, làm tròn gần nhất | Quy định chung (Thông tư 98/2020/TT-BTC) |

- Quy tắc chỉ dùng khi app tự tính. Số CCQ đã ghi không bao giờ bị cắt; app hiện đủ các chữ số.
- Số đã ghi lẻ hơn quy tắc của quỹ thì có nhãn "Cần đối chiếu" kèm giải thích (chi tiết giao dịch, form bán, lịch sử quỹ, xem trước khi nhập Excel).

### Ngân hàng

- "Gửi vào": chỉ hiện khi mục tiêu có sổ tích luỹ. Có 1 sổ mở → chọn sẵn. 0 sổ → mở sổ mới. Nhiều hơn 1 → không chọn sẵn. Tải danh sách lỗi thì có "Thử lại".
- Sổ đang khoá nạp hoặc đã đáo hạn: hiện lý do và nút "Mở sổ kế nhiệm".
- Ngân hàng, Loại tiết kiệm (Có kỳ hạn / Tích luỹ / Không kỳ hạn), Số tiền, Lãi suất, Ngày đáo hạn.
- Chọn ngân hàng từ danh sách, hoặc bấm nút tìm và gõ tên hay mã, không cần dấu; hiện tối đa 6 kết quả (`BankSelect.tsx`). Form "Chuyển sang tài sản khác" dùng cùng ô này.
- Dưới ngày đáo hạn có "Kỳ hạn thực tế": số tháng nếu tròn tháng, nếu không là số ngày.
- Có kỳ hạn: thêm "Quỹ đầu tư nhận tiền (khi không gửi lại)". Mặc định là quỹ DCA của mục tiêu.
- Tích luỹ: thêm "Ngừng nhận nạp trước đáo hạn (ngày)".
- Không kỳ hạn: không có ngày đáo hạn, lãi suất không bắt buộc.
- Lãi ước tính = làm tròn(số tiền × lãi% × số ngày / 365).
- Nạp vào sổ có sẵn: chỉ cần số tiền và lãi suất (`tops_up_deposit_id`). Lãi suất lấy theo sổ, đổi được cho riêng lần gửi này.
- Khi sửa: sổ tích luỹ không đổi được loại; sổ có kỳ hạn chuyển được thành tích luỹ.

### Vàng

- Thương hiệu (PNJ, DOJI, SJC, Bảo Tín), Loại vàng (Vàng miếng, Vàng nhẫn, Vàng khác), Đơn vị (Chỉ/Lượng), Số lượng, Đơn giá. Thương hiệu và loại vàng bắt buộc khi ghi mới.
- Lưu theo chỉ. 1 lượng = 10 chỉ. Đổi đơn vị thì cả số lượng và giá tự đổi, tổng tiền giữ nguyên.

### Khoản định kỳ và DCA trong kế hoạch

- Số tiền khớp khoản định kỳ thì form báo: khoản này được tính là khoản đó của tháng.
- Ghi nhận vào sổ liên kết: `POST /api/v1/recurring-savings/{id}/topup`.
- Khoản định kỳ liên kết với sổ có kỳ hạn: tiền được ghi thành một khoản không kỳ hạn riêng, chờ đến khi sổ đáo hạn.
- Sổ mới lớn hơn khoản định kỳ: chỉ phần theo kế hoạch được tính cho tháng (`folds_recurring_saving_id`). Có ô để tính cả số tiền.
- Lần ghi trước được dùng để điền sẵn ngân hàng, lãi suất, kỳ hạn. Đổi ngày gửi thì ngày đáo hạn điền sẵn đổi theo; ngày do người dùng tự nhập được giữ.
- Tháng đang ghi đã có trong số dư đầu kỳ của khoản đó: form hỏi đây là tiền nào (xem "Ghi khoản đã có trong số dư đầu kỳ" dưới đây).
- **DCA đã lên kế hoạch** chỉ thành giao dịch khi bấm "Xác nhận đã mua". Trước đó nó không vào tài sản, sổ giao dịch, số đếm hay kiểm tra trùng.
- Ghi nhận cho một dòng kế hoạch: form cho xem trước dự kiến tháng, đã góp, sau khi lưu, còn thiếu hoặc vượt. Chọn quỹ hay mục tiêu khác thì báo khoản này không tính vào dòng đó.

### Ghi khoản đã có trong số dư đầu kỳ (`OpeningBalance.tsx`, `RecordedBalance.tsx`, `lib/openingBalances.ts`)

Form hỏi "Khoản bạn sắp ghi là tiền nào?". Phải trả lời mới lưu được.

| Trả lời | Kết quả |
|---|---|
| Khoản tiền mới | Cộng thêm. Tổng tài sản tăng |
| Khoản tiền đã có trong số dư đầu kỳ | Phải tích xác nhận. Khoản gửi thay cho số dư đầu kỳ, hết hoặc một phần. Tiền không bị tính hai lần |
| Chưa chắc | Mở lịch sử của mục tiêu để kiểm tra |

- Form giải thích ba khái niệm: số dư đầu kỳ, đã góp trong tháng, khoản góp mới. Có bảng cho thấy số nào đổi.
- **Sửa khoản đã thay số dư đầu kỳ:** tăng số tiền thì hỏi phần tăng là tiền mới hay lấy từ số dư còn lại. Giảm thì phần thừa trở lại số dư. Loại tài sản, mục tiêu và tháng kế hoạch bị khoá. Sổ đã tái tục hoặc gộp nhiều tháng thì khoá cả số tiền.
- **Xoá** thì tiền trở lại số dư đầu kỳ.
- Đã có giao dịch dựa vào khoản này (rút, chuyển, tái tục, nạp thêm) thì có thể bị chặn. Form kể các giao dịch đó.
- Số dư đầu kỳ đã đổi từ lúc mở form thì không lưu và báo kiểm tra lại.

### Tháng góp (`plan_month`, `lib/planPeriod.ts`)

- Mặc định khoản góp tính vào tháng của ngày giao dịch.
- Ngày giao dịch khác tháng của kế hoạch đang ghi thì form hỏi "Tính vào kế hoạch tháng nào?": theo ngày giao dịch (mặc định) hoặc giữ cho kế hoạch này.
- Khoản được tính cho tháng khác thì có nhãn "Kế hoạch {tháng}" ở sổ giao dịch, hoạt động gần đây và lịch sử mục tiêu. Chi tiết giao dịch có dòng "Tính vào kế hoạch".
- Khi sửa ngày, tháng góp đổi theo ngày. Nếu người dùng đã chọn tháng khác thì tháng đó được giữ.

### Kiểm tra dữ liệu

Nút lưu luôn bấm được. Bấm khi còn thiếu thì form nói phần thiếu và đưa con trỏ tới ô đó.

| Lỗi | Thông báo |
|---|---|
| Thiếu quỹ | Vui lòng chọn quỹ đầu tư. |
| Thiếu số tiền | Vui lòng nhập số tiền. |
| Thiếu số CCQ | Vui lòng nhập số CCQ. |
| Phí ≥ số tiền mua | Phí phải nhỏ hơn số tiền mua. |
| Thiếu ngân hàng | Vui lòng chọn ngân hàng. |
| Kỳ hạn thiếu lãi suất | Vui lòng nhập lãi suất. |
| Thiếu ngày đáo hạn | Vui lòng nhập ngày đáo hạn. |
| Đáo hạn ≤ ngày gửi | Ngày đáo hạn phải sau ngày gửi. |
| Thiếu thương hiệu vàng | Vui lòng chọn thương hiệu. |
| Thiếu loại vàng | Vui lòng chọn loại vàng. |
| Ngày tương lai | Ngày giao dịch không thể ở tương lai. |

Vàng thiếu số lượng/giá, bán thiếu khoản, thiếu ngày cũng có lỗi riêng. Ngày tương lai chỉ được nhận khi ghi mới từ một kế hoạch. Sổ cũ không có ngân hàng vẫn lưu được khi sửa.

- **Trạng thái:** đang tải, lỗi (có "Thử lại"), không có khoản để bán, sửa bản ghi đã bị xoá (đóng form, báo toast).
- **API:** `POST /api/v1/investment-transactions`, `PUT /api/v1/investment-transactions/[id]`.

## 2. Bán / rút

- **Hai đường:** (a) tab Bán/Rút trong form thêm; (b) `SellWithdrawSheet.tsx` mở từ mục tiêu hoặc dashboard (desktop 560, mobile sheet). Cả hai dùng chung các trường trong `SaleForm.tsx`, `saleModel.ts`.
- **Artboard:** `txAddSellFund/Bank/Gold` (và `M-`), `txSell`, `M-txSell`, `txSellDone`.

| Loại | Nhập | Cách tính |
|---|---|---|
| Quỹ | Số CCQ hoặc giá trị bán, NAV bán, Phí, Thuế | Thuế mặc định = làm tròn(giá trị bán × 0,1%), sửa được. Thực nhận = giá trị bán − phí − thuế. Giá vốn theo tỷ lệ. |
| Ngân hàng | Gốc rút, Lãi thực nhận (bắt buộc, không có thì nhập 0) | Tổng thực nhận = gốc + lãi. Gõ tổng thì app tính ra lãi. |
| Vàng | Số lượng (chỉ hoặc lượng), Giá bán | Tiền = số lượng × giá. Giá vốn theo tỷ lệ. Không có phí, thuế. |

- Bán từ form thêm chỉ có quỹ, ngân hàng, vàng. Không bán được cổ phiếu.
- **Bán một phần:** nút 25%, 50%, 75%. **"Tất cả"** lấy đúng toàn bộ số dư, không làm tròn. Bán hoặc rút hết thì hỏi xác nhận trước khi lưu.
- NAV bán có hai trạng thái tham chiếu / khớp lệnh như khi mua. NAV chưa xác nhận thì giao dịch là tạm tính.
- Ngân hàng: lãi tạm tính chỉ là gợi ý, bấm "Dùng số này" mới điền. Rút trước hạn có cảnh báo chỉ được lãi không kỳ hạn.
- Bị chặn khi: vượt số dư, phí và thuế ≥ giá trị bán, thực nhận ≤ 0, ngày tương lai, ngày trước ngày mua hoặc ngày gửi (ngân hàng, vàng).
- **"Tiền này đi đâu?"** (`MoveIntoFields.tsx`)
  - "Rút khỏi danh mục đang theo dõi" (mặc định): app không theo dõi tiền mặt nên tài sản giảm.
  - "Chuyển sang tài sản khác đang theo dõi": ghi luôn khoản mua quỹ, gửi tiền hoặc mua vàng. Hai giao dịch được tạo cùng lúc (`move_into`, RPC `record_transfer`), khoản bán lưu khoản mua nó trả tiền ở `moved_to_fund_tx_id`. Không tính là vốn góp mới; lãi/lỗ của lần bán vẫn được ghi nhận. Số chuyển không vượt số thực nhận; phần còn lại rời danh mục. Sổ tích luỹ không có lựa chọn này.
- Khi mở từ mục tiêu và tiền rời danh mục, có tuỳ chọn "tính vào tiến độ" (`affects_progress`). Tắt đi: tài sản ròng vẫn trừ, thanh tiến độ không trừ (`lib/dashboardOverview.ts`).
- **API:** `POST /api/v1/investment-transactions` (`transaction_type: withdrawal`, `parent_transaction_id` hoặc `fund_id`). Sổ tích luỹ: `POST /[id]/withdraw-book`.

## 3. Sổ giao dịch (ledger)

- **Điểm vào:** menu/tab "Giao dịch". Là overlay (lớp phủ), không có route riêng. Trang Kế hoạch cũng mở nó cho riêng một khoản góp: có tiêu đề riêng, không có bộ lọc.
- **Code:** `TransactionLedgerSheet.tsx`. Desktop dialog rộng 880; mobile sheet.
- **Artboard:** `Ledger`, `M-Ledger`, `txLedgerEmpty`, `txLedgerLoading`, `txLedgerError`.
- **Lọc:** Tài sản (quỹ, ngân hàng, cổ phiếu, vàng), Mục tiêu (gồm "Chưa gán"), Từ, Đến. Có Reset. Mobile: nằm sau nút "Bộ lọc".
- **Desktop:** bảng Ngày, Giao dịch, Tài sản, Mục tiêu, Số tiền, Sửa/Xoá. **Mobile:** nhóm theo ngày, bấm dòng để mở chi tiết. 20 dòng/trang.
- **Nhãn loại** (`features/dashboard/transactionUtils.ts`, `txActionLabel`): Mua quỹ, Gửi tiết kiệm, Mua cổ phiếu, Mua vàng; Bán quỹ, Rút tiết kiệm, Bán cổ phiếu, Bán vàng; Tất toán (rút hết sổ); Tái tục tiết kiệm; Chờ gộp (`held_for_merge`); Đã gộp (`consumed_by_inv_id`).
- Kỳ gửi đã đóng vẫn có trong sổ, gắn nhãn "Đã tái tục".
- DCA chưa ghi nhận không có trong sổ (`app/api/v1/investment-transactions/route.ts`).
- **Trạng thái:** đang tải; lỗi + Thử lại; trống (chỉ một bộ nút: Thêm giao dịch, Dán từ Excel; ẩn thanh công cụ); không khớp bộ lọc.
- **API:** `GET /api/v1/investment-transactions` (page, limit tối đa 1000, asset_type, goal_id, unassigned, from_date, to_date, fund_id, recurring_saving_id, ids, include_history).

### Chi tiết, sửa, xoá

- **Chi tiết** (`txDetail`, rộng 420): ngày, mục tiêu, giá, số đơn vị, trạng thái (tạm tính / đã ghi nhận / theo NAV khớp lệnh), phí, thuế, giá vốn, lãi/lỗ đã thực hiện, tiền đi đâu, loại vàng, lãi suất, đáo hạn, ghi chú, nút Xoá/Sửa. Mở từ hoạt động gần đây và từ sổ giao dịch.
- **Lần tái tục** (`lib/renewals.ts`): chi tiết ghi gốc chuyển tiếp, lãi nhập gốc, lãi nhận về, gốc rút ra, tiền thêm vào, gốc kỳ mới. Kỳ đã đóng không sửa, không xoá được.
- **Sửa khoản rút ngân hàng** (`txEditWithdraw`): chỉ sửa số tiền thực nhận, ngày, ghi chú, tính vào tiến độ. Gốc đã rút giữ nguyên.
- **Sửa lần bán quỹ, vàng, hoặc lần chuyển tài sản** (`EditSaleSheet.tsx`, `lib/saleEdit.ts`):
  - Sửa được số lượng, giá hoặc NAV, phí, thuế, số nhận được, ngày. Giá vốn và lãi/lỗ tính lại.
  - Số nhận được thay đổi mà tiền đã chuyển sang tài sản khác thì phải chọn: "Cập nhật toàn bộ lần chuyển", hoặc "Giữ nguyên số tiền đã chuyển" và xác nhận phần chênh lệch đi đâu hoặc lấy từ đâu.
  - Trước khi lưu có bảng thay đổi: giá trị còn lại, lãi/lỗ, tài sản ròng, vốn góp, mục tiêu.
  - Hai phía được lưu cùng lúc. Dữ liệu đã đổi từ lúc mở, hoặc có lần bán khác dựa vào số này, thì không lưu gì.
  - Mở khoản mua thuộc một lần chuyển thì form ghi chú điều đó và có nút "Sửa lần chuyển tài sản".
- **Dòng Chờ gộp / Đã gộp:** không sửa được.
- **Cổ phiếu** (`txEditStock`): form riêng trong ledger. Lỗi: số tiền phải > 0, bắt buộc ngày.
- **Loại khác:** mở form thêm ở chế độ sửa.
- **Sửa từ khoản nắm giữ** (`EditHoldingSheet`, `txEditPicker`): nhiều giao dịch thì chọn 1. Khoản bán không có trong danh sách này.
- **Xoá** (`txDeleteConfirm`): hỏi xác nhận. Nếu sổ có khoản định kỳ liên kết thì cảnh báo bỏ liên kết. Khoản được trả bằng tiền thưởng thì ghi rõ số tiền thưởng trở lại.
- **Xoá lần chuyển tài sản** (`UndoMoveDialog.tsx`): xoá từ phía nào cũng mở hộp thoại riêng, kể mọi phần của lần chuyển, số giao dịch sẽ xoá và số liệu sau khi xoá. Đồng ý thì xoá **cả lần chuyển**, gồm mọi quỹ được chia. Bị chặn khi tài sản nhận đã bán, đã rút, đã tái tục, sổ nhận có lần nạp sau, hoặc sổ nguồn đã tái tục; hộp thoại nói lý do và việc cần làm trước, không đổi gì.
- **Bị từ chối xoá** (`txDeleteRefused`, `deleteTransaction.ts`): ví dụ còn khoản rút, đang là đích gộp, có lịch sử tái tục, là gốc của sổ tích luỹ.

### Lịch sử một quỹ

`TransactionHistorySheet.tsx` (`M-txHistory`): giá trị hiện tại, lãi/lỗ chưa thực hiện và đã thực hiện (nếu đã bán một phần), "Giá vốn còn giữ" (gồm phí), số CCQ, NAV, danh sách lần mua (số CCQ ước tính có ghi rõ), nút thêm giao dịch.

## 4. Dán từ Excel

- **Code:** `ImportForm.tsx`, `lib/parseExcelPaste.ts`, `lib/importDuplicates.ts`. Modal rộng 640.
- **Artboard:** `txImport`, `M-txImport`.
- **Bước:** chọn loại (quỹ/ngân hàng/vàng) → quỹ, mục tiêu → tải file mẫu hoặc dán → gán cột → xem trước → "Nhập {n} giao dịch".
- App đoán cột theo tiêu đề và vị trí. Người dùng đổi được từng cột hoặc bỏ qua cột.

| Loại | Cột (in đậm = bắt buộc) |
|---|---|
| Quỹ | **Ngày** và **2 trong 3**: Số tiền, NAV, CCQ |
| Ngân hàng | **Ngày, Số tiền**, Lãi suất, Đáo hạn, Ngân hàng |
| Vàng | **Ngày** và **2 trong 3**: Số tiền, Giá, Số lượng; Nơi mua |

- Thiếu 1 trong 3 số thì app tính số còn lại và ghi rõ là tự tính. Số CCQ tự tính theo quy tắc của quỹ đã chọn (mục 1).
- Ngày: d/m/y, m/y (lấy ngày 1) hoặc ISO. Không nhận ngày tương lai.
- Số: kiểu Việt hoặc Anh. Không rõ dấu chấm/phẩy là gì thì báo lỗi. Số tiền, giá, số lượng lệch quá 5% thì báo lỗi.
- Số CCQ trong file được giữ đủ chữ số; lẻ hơn quy tắc của quỹ thì gắn "Cần đối chiếu".
- Đáo hạn phải đủ ngày và sau ngày gửi. Có đáo hạn mà thiếu lãi suất là lỗi.
- Trùng = cùng ngày, số tiền (làm tròn), số đơn vị (4 số lẻ). So với sổ giao dịch và với các dòng trên. Dòng trùng không được tích sẵn.
- Có thể trùng: cùng ngày và 2 trong 3 số (số tiền, số CCQ, NAV) khớp trong mức làm tròn. Dòng ghi "Có thể trùng, số liệu lệch do làm tròn" và cũng không được tích sẵn.
- Không kiểm tra được trùng thì chưa cho nhập, có nút thử lại.
- Xem trước có nút "Chọn các dòng không trùng" và "Bỏ chọn tất cả"; dòng tốt ghi "Hợp lệ". Mobile: mỗi dòng là một thẻ, hiện đủ các cột. Chân form luôn trong tầm nhìn.
- Nhập xong: toast có "Hoàn tác" trong 15 giây.
- **API:** `POST /api/v1/investment-transactions/batch`, tối đa 500 dòng.

## 5. Gán vào mục tiêu

- **Code:** `AssignGoalSheet`, mở từ phần "Chưa phân bổ". **Artboard:** `txAssign`, `M-txAssign`, `txAssignDone`.
- Chọn mục tiêu (thấy số còn lại, %). "Xác nhận gán". Báo "Đã gán vào …" rồi tự đóng sau 1,5 giây.
- Chưa có mục tiêu nào: có nút "Tạo mục tiêu" ngay trong sheet. Tạo xong thì mục tiêu đó được chọn sẵn.
- **API:** `PUT /[id]/assign`; gán nhiều: `POST /api/v1/investment-transactions/assign` (409 nếu khoản đã được chuyển).

## 6. Gửi tiết kiệm thay DCA (park)

- **Điểm vào:** dòng DCA trên trang Kế hoạch. **Code:** `ParkDcaSheet.tsx`, `useParkDca.tsx`. **Artboard:** `txParkDca`, `M-txParkDca`.
- Trường: ngân hàng, gộp thêm DCA cùng mục tiêu, số tiền, lãi suất, kỳ hạn (mặc định 6 tháng), ngày gửi.
- Nút chỉ bật khi số tiền, lãi suất, kỳ hạn > 0 và có ngày.
- **API:** `POST /api/v1/monthly-plans/{planId}/dca-skips/park` (RPC `park_dca_lines_in_deposit`). Bỏ park thì sổ bị xoá, dòng DCA chờ mua lại.

## 7. Sổ kế nhiệm

- Dùng khi sổ tích luỹ đang khoá nạp hoặc đã đáo hạn. **Code:** `SuccessorBookSheet`. **Artboard:** `txSuccessor`.
- Trường: số tiền nạp, ngày nạp, đáo hạn sổ mới, lãi suất, khoá nạp.
- Nếu sổ cũ vẫn nhận nạp vào ngày đó: đề nghị "Ghi thành nạp thêm vào sổ cũ".
- **API:** `POST /[id]/successor`; huỷ: `DELETE /[id]/successor`.

## 8. Xử lý đáo hạn

- **Điểm vào:** thẻ "Cần xử lý" trên dashboard (`AttentionCard.tsx`), chi tiết mục tiêu.
- **Code:** `MaturityResolveSheet.tsx` chứa cả sheet mobile và `MaturityResolveModal` (desktop, 460); hai bên dùng chung một nội dung. Thêm: `maturityResolve*.tsx`, `features/dashboard/maturity/`, `lib/maturity.ts`, `lib/mergeEligibility.ts`.
- **Thẻ nhắc:** hiện khi còn ≤ 7 ngày hoặc đã quá hạn. Từ 2 sổ cùng mục tiêu đáo hạn sát nhau có nút "Gộp lại" (`lib/mergeCluster.ts`).
- **Gợi ý:** nhập lãi 12 tháng hiện tại. Lãi ≥ ngưỡng (mặc định 8%, đổi trong Cài đặt) → tái tục; thấp hơn → chuyển quỹ (`lib/renewThreshold.ts`). Chưa nhập lãi: có khoản định kỳ liên kết hoặc tiền chờ gộp thì gợi ý gộp, còn lại gợi ý tái tục gốc + lãi.
- **Không chọn sẵn:** cách được gợi ý chỉ có nhãn "Gợi ý". Người dùng phải tự chọn; trước đó nút ghi "Chọn một cách ở trên".
- **Hiển thị:** các cách chia 3 nhóm "Tiếp tục gửi", "Chuyển sang đầu tư", "Rút tiền". Form cho xem gốc kỳ cũ, lãi nhập gốc, phần thêm hoặc rút, gốc kỳ mới và ảnh hưởng tới mục tiêu.

### Các cách xử lý

| Cách | Điều kiện | Gốc kỳ mới / kết quả | Artboard |
|---|---|---|---|
| Tái tục gốc + lãi | | gốc + lãi | `txMaturityRenew` |
| Tái tục chỉ gốc | | gốc; lãi ra ngoài | `txMaturityPrincipal` |
| Đổi số tiền / kỳ hạn | | số bạn nhập | `txMaturityChange` |
| Tất toán & gửi lại (gộp) | có khoản định kỳ, sổ khác hoặc ví chờ gộp | tổng gửi lại + sổ gộp + ví chờ | `txMaturityCombine` |
| Chuyển sang quỹ đầu tư | không áp dụng cho sổ tích luỹ | mua quỹ, vẫn thuộc mục tiêu | `txMaturityMove`, `txMaturityMoveMany`, `txMaturityMoveDone` |
| Rút / để dành gộp | | rút ra ví, hoặc giữ chờ gộp | `txMaturityWithdraw`, `txMaturityCash`, `txMaturityHeld` |
| Đã hẹn sổ kế nhiệm | thay toàn bộ form | gộp vào sổ kế nhiệm, hoặc huỷ bàn giao | `txMergeSuccessor` |

Mobile có `M-` cho Renew, Combine, Move, Withdraw. Khác: `txMaturityDone`, `txMaturityTooEarly`.

### Quy tắc

- Ngày đáo hạn mới = đáo hạn cũ + kỳ hạn (tháng). Sửa được. Phải sau đáo hạn cũ. Kỳ hạn mặc định là kỳ hạn cũ; không rõ thì 12 tháng.
- Mở từ một mục tiêu thì form ghi tên mục tiêu và ảnh hưởng tới nó.
- **Ngân hàng đích:** đổi được khi tái tục, kể cả sổ tích luỹ.
- **Quá sớm:** chưa đáo hạn và còn > 1 ngày thì khoá tái tục và chuyển quỹ. Rút vẫn được.
- **Gộp sổ khác:** ngân hàng, không phải sổ tích luỹ, còn gốc, cùng mục tiêu, cùng loại tiền, không thế chấp, lệch đáo hạn trong cửa sổ (mặc định 7 ngày, chỉnh từ 1 đến 90). Sổ đang xử lý mà thế chấp thì không nhận thêm tiền. Chỉ lỗi "ngoài cửa sổ" được "Gộp sớm?". Nhập số tiền thực nhận cho từng sổ.
- **Để dành gộp:** chỉ đề nghị khi có sổ cùng mục tiêu đáo hạn sau, trong cửa sổ. Tiền không rời mục tiêu. Có sổ như vậy thì cách này được chọn sẵn khi bấm rút.
- **Sổ tích luỹ:** có ô "Tiếp tục là sổ tích luỹ".
- **Rút ra ví:** đóng form này và mở `SellWithdrawSheet` điền sẵn.
- **Chuyển quỹ:** CCQ ước tính theo NAV hiện tại và quy tắc của quỹ (mục 1). Chia nhiều quỹ thì tổng phải bằng số thực nhận. Khi lệnh khớp phải sửa lại. Thẻ "Cần xử lý" nhắc cập nhật.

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

## Phát hiện khi đọc code

Chỉ đọc code, chưa chạy lại trên app (trừ mục 1 và 2, đã tái hiện và đã sửa).

1. ~~Chia nhiều quỹ: tổng lệch vẫn gửi được.~~ Đã sửa ở #946 (issue #942): nút xác nhận chỉ bật khi tổng các quỹ bằng "Tiền thực nhận", form báo số tiền còn thiếu, và API cũng từ chối nếu tổng lệch.
2. ~~Ghi chú bị mất khi gửi sổ mới có chọn ngân hàng.~~ Đã sửa ở #947 (issue #943): ghi chú người dùng gõ được giữ; tên ngân hàng chỉ dùng khi ghi chú trống.
3. **Lỗi từ server hiện tiếng Anh** trong giao diện tiếng Việt. Một vài lỗi được dịch (ngày tương lai ở `lib/apiErrors.ts`, chuyển tài sản bị từ chối); phần lớn lỗi khác khi thêm, sửa, tái tục hiện nguyên văn. `ParkDcaSheet.tsx` hiện nguyên văn mọi lỗi.
4. **Ngày đáo hạn trong park DCA hiện dạng `2027-06-23`** (`ParkDcaSheet.tsx:205`), khác định dạng dd/mm/yyyy ở nơi khác.
5. Nhiều chuỗi trong các sheet (đáo hạn, park, sổ kế nhiệm, gán mục tiêu) viết cứng theo `isVi`, không nằm trong `messages/vi.json`. Khó dịch và khó kiểm thử.
6. **Thiếu chuỗi dịch trong form sửa của ledger.** `TransactionLedgerSheet.tsx:489` gọi `maturityNotAfterDeposit` trong nhóm `transactions`, nhưng `messages/vi.json` chỉ có khoá này trong nhóm `addTx`. Nhánh này dành cho ngân hàng, còn form đó chỉ mở cho cổ phiếu, nên có thể không bao giờ chạy tới.
