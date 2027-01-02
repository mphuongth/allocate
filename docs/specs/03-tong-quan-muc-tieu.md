# Tổng quan và Mục tiêu

Tiền: VND. "Hôm nay" luôn theo giờ Việt Nam (`lib/dates`).
Code chính: `app/assets/DashboardClient.tsx`, `lib/dashboardOverview.ts`, `features/dashboard/`.

## 1. Tổng quan (`/dashboard`)

Artboard: `Main.dc.html` (desktop), `M-Dashboard.dc.html` (mobile).

**Vào từ:** menu "Tổng quan", `/dashboard?goal=<id>` (mở thẳng một mục tiêu) hoặc `/dashboard?insurance=<id>` (mở thẳng một bảo hiểm). Menu có badge số việc "Cần xử lý". Khi chưa mở Tổng quan, badge không tính các việc về kế hoạch tháng (`components/navigation/useMaturingDepositsCount.ts`).

**Layout**
- Desktop (từ 768px): tiêu đề "Tổng quan / Xin chào, {tên}", nút "Giao dịch" và "Mục tiêu mới". Cả trang chỉ có một thanh cuộn (`DashboardColumns.tsx`). Từ 1280px là 2 cột, cột phải luôn trong tầm nhìn; nếu nó cao hơn màn hình thì có nút "Xem thêm". Từ 768 đến 1279px, cột phải xếp lên trên. Cột phải là panel Tài sản ròng; khi chọn mục tiêu hoặc bảo hiểm thì đổi thành chi tiết.
- Mobile: 1 cột. Nút "Tải báo cáo PDF" ở góc phải (ẩn khi tài khoản trống).

**Thứ tự khối (mobile):** Tài sản ròng → Cần xử lý → thẻ khoản đầu tiên → Mục tiêu (hoặc thẻ "Bạn chưa có mục tiêu nào") → thẻ Kế hoạch tháng → Thử thách hôm nay → Đã hoàn thành → Chưa phân bổ → Bảo hiểm → Khoản nợ → Cho vay → Tiền thưởng (spec 04) → Hoạt động gần đây → "Giá quỹ · ghi nhận … trước".
Desktop giống vậy, trừ: không có thẻ Kế hoạch tháng; Thử thách hôm nay nằm ngay sau Cần xử lý; Tài sản ròng, "Xuất báo cáo" và dòng giờ ghi nhận giá quỹ nằm ở cột phải. Dòng của vàng ghi "Giá DOJI · ghi nhận … trước", hoặc "Theo giá mua · chưa có giá vàng".

**Thẻ Kế hoạch tháng** (`MonthPlanCard.tsx`, chỉ mobile): mở `/planning`. Chưa có kế hoạch thì ghi "Chưa lập kế hoạch. Bắt đầu bằng thu nhập tháng này."; có rồi thì hiện thu nhập (đã tính quyết toán thuế, spec 06). Không đọc được kế hoạch thì ẩn thẻ. Thẻ chỉ đọc, không ghi gì.

**Thẻ mục tiêu đầu tiên** (`FirstGoalCard.tsx`): hiện khi đã có tài sản nhưng chưa có mục tiêu. Nút "Tạo mục tiêu đầu tiên". Khi mọi mục tiêu đã hoàn thành, thẻ đổi thành "Bạn đã hoàn thành mọi mục tiêu" với nút "Tạo mục tiêu mới".

**Thẻ khoản đầu tiên** (`FirstInvestmentCard.tsx`): hiện khi có mục tiêu nhưng chưa có khoản nào. Bấm nút thì chọn loại: Ngân hàng, Quỹ đầu tư, Vàng (`AssetKindPicker.tsx`). Form mở đúng loại đó và chọn sẵn mục tiêu vừa tạo, hoặc mục tiêu duy nhất.

**Thẻ "Hiện bạn không còn tài sản đang theo dõi"** (`SoldEverythingCard.tsx`): hiện khi đã từng góp vốn nhưng nay không còn giữ gì. Ghi "Vốn góp thực tế" và "Số tiền đã rút khỏi danh mục", có nút "Ghi nhận tài sản mới" (hỏi loại tài sản) và "Xem lịch sử giao dịch". Bán xong khoản cuối cùng thì trang cuộn tới thẻ này.

**API:** `GET /api/v1/dashboard/overview`, `GET /api/v1/dashboard/history?range=1m|3m|6m|1y|all`, `GET /api/v1/dashboard/change?range=…`, `GET /api/v1/investment-transactions?limit=5&include_history=true`, `GET /api/v1/monthly-plans` (chỉ đọc). Khối Tiền thưởng tự đọc `GET /api/v1/bonuses`; lỗi ở đó không ảnh hưởng phần còn lại.

| Trạng thái | Hiển thị | Artboard |
|---|---|---|
| Đang tải lần đầu | Skeleton | `asLoading` |
| Trống | "Chưa có tài sản nào". 3 thẻ: "Tạo mục tiêu", "Ghi nhận tài sản đang có", "Lập kế hoạch tháng". "Ghi nhận tài sản đang có" hỏi loại tài sản rồi mới mở form. Đã có kế hoạch tháng này thì tiêu đề là "Kế hoạch tháng đã có" và thẻ kế hoạch hiện thu nhập. Link nhỏ "Thêm quỹ đầu tư", "Thêm Bảo hiểm", "Quản lý trong Cài đặt". Khối Nợ, Cho vay và Tiền thưởng trống | `asEmpty`, `asEmptyM` |
| Lỗi tải | Thông báo + "Thử lại" | `asError` |
| Lưu xong nhưng tải lại lỗi | "Đã lưu, nhưng số liệu bên dưới chưa cập nhật…" | `asError` |
| Có mục tiêu nhưng chưa có khoản nào | Thẻ "Mục tiêu đã sẵn sàng" | `asFirstInvestmentM` |

**Cache** (`features/dashboard/useOverviewData.ts`): hiện cache trước. Trên PWA có kéo để tải lại, và tải lại khi mở lại app sau hơn 30 giây.

## 2. Tài sản ròng

Nhãn: "Tài sản ròng đang theo dõi".

**Công thức** (`lib/dashboardOverview.ts`)
- Tổng tài sản = giá trị các khoản đang giữ + tiền "chờ gộp" + **gốc cho vay chưa thu**.
- Tiết kiệm định kỳ chỉ được tính khi đã ghi nhận thành khoản gửi thật. Ngoại lệ: số dư đầu kỳ của các tháng cũ (`recurring_opening_balances`, spec 01). Ghi nhận hay sửa kế hoạch không làm số dư này đổi.
- Tổng nợ = gốc còn lại + lãi đã đến hạn chưa trả.
- Tài sản ròng = Tổng tài sản − Tổng nợ.
- Tiền thưởng còn lại không nằm trong các số này.

**Lãi/lỗ** (`lib/profit.ts`): tính trên tài sản đầu tư và tiền gửi, không gồm tiền cho vay.

| Số | Cách tính |
|---|---|
| Lãi/lỗ từ trước đến nay (tổng) | Giá trị hiện tại + tiền đã rút ra ngoài − vốn góp thực tế |
| Lãi/lỗ chưa thực hiện | Giá trị hiện tại − giá vốn của phần còn giữ |
| Lãi/lỗ đã thực hiện | Lãi/lỗ từ trước đến nay − lãi/lỗ chưa thực hiện |
| Tỷ lệ % | Lãi/lỗ từ trước đến nay ÷ vốn góp thực tế |

- Tỷ lệ % không phải lãi suất theo năm và không tính thời gian góp.
- Bán khoản này chuyển thẳng sang khoản khác (đã liên kết), tiền chờ gộp và gộp sổ không tính là vốn mới. Chuyển giữa hai mục tiêu thì rời mục tiêu này và vào mục tiêu kia.
- Ghi bán và mua thành hai giao dịch rời nhau: app hiểu là rút ra rồi góp lại, nên vốn góp thực tế tăng.
- Lãi nhập gốc khi tái tục là chưa thực hiện cho tới khi rút. Lãi nhận về khi tái tục là đã thực hiện.
- Phí và thuế đã nằm trong số tiền.
- Không lưu lãi/lỗ vào giao dịch. Sửa hoặc xoá giao dịch thì các số tự tính lại.
- Giới hạn: kỳ tái tục không ghi tiền lãi thì phần tăng thêm bị tính là vốn góp. App báo có bao nhiêu kỳ như vậy.

**Hiển thị:** số lớn (luôn viết đầy đủ, số dài thì chữ nhỏ lại), lãi/lỗ (xem dưới), biểu đồ, 5 mốc (mặc định 1Y), KPI ("Vốn góp thực tế" không gồm tiền cho vay, "Tổng tài sản", dòng "Nợ", dòng "Đang cho vay" nếu > 0), thanh phân bổ (Quỹ đầu tư, ETF, Tiết kiệm, Vàng kèm số chỉ, Cổ phiếu). Gốc cho vay không nằm trong thanh phân bổ.
- Lãi/lỗ ngay dưới số lớn (`ProfitSummary.tsx`, PR #957), giống nhau trên mobile và desktop:
  - "Lãi/lỗ đang giữ": lãi/lỗ chưa thực hiện, chỉ của phần còn giữ. Không kèm %.
  - "Lãi/lỗ từ trước đến nay": tổng lãi/lỗ, kèm tỷ lệ %. Hai dòng có thể ngược dấu.
  - Lãi/lỗ đã thực hiện bằng 0 thì hai số như nhau, chỉ hiện dòng "từ trước đến nay".
  - Không đổi theo mốc thời gian của biểu đồ.
- "Chi tiết lãi/lỗ và vốn" (`ProfitDetails.tsx`, mở/đóng được), theo thứ tự: "Lãi/lỗ từ trước đến nay"; "Trong đó, lãi/lỗ đã thực hiện"; "Lãi/lỗ đang giữ (chưa thực hiện)"; "Vốn góp thực tế"; "Số tiền đã rút khỏi danh mục" (nếu có); "Giá vốn còn nắm giữ"; rồi giải thích cách tính. Tỷ lệ % ở đây gọi là "Tỷ suất tích lũy".
- Một đường kẻ tách các số không đổi theo thời gian với biểu đồ và 5 mốc.
- Chưa có tài sản và lịch sử nào thì mobile ẩn 5 mốc thời gian và phần giải thích thay đổi.
- Desktop: panel hẹp thì viết gọn các số phụ, rộng thì viết đầy đủ.
- Mobile: số viết đầy đủ. KPI, phân bổ và phần giải thích cách tính nằm sau nút "Xem chi tiết".

**Biểu đồ** (`NetWorthTrend.tsx`, `app/api/v1/dashboard/history/route.ts`)
- Chỉ dùng các ngày đã ghi lại, không dựng số từ ngày giao dịch. Điểm cuối là số hiện tại trên thẻ.
- Có nợ thì chọn được "Tài sản ròng" (mặc định) hoặc "Tổng tài sản". Snapshot lưu tổng tài sản; tài sản ròng của ngày cũ = số đó trừ nợ tính từ các lần trả có ngày.
- Không đọc được nợ thì chỉ vẽ tổng tài sản và ghi "chưa trừ nợ".
- Dưới biểu đồ ghi ngày và số đầu kỳ, số hiện tại.
- Dưới 2 ngày: "Biểu đồ sẽ hiện khi có dữ liệu từ 2 ngày trở lên."

**"Con số này được tính thế nào?"** (`NetWorthScope.tsx`): chỉ gồm những gì đã ghi trong Cairn, không gồm tiền mặt hay tài khoản thanh toán.

**"Vì sao tài sản ròng thay đổi?"** (`lib/assetChange.ts`, `AssetChangeSection.tsx`): mở/đóng được, theo mốc thời gian đang chọn. Tính từ ngày có snapshot đầu tiên trong kỳ đến hiện tại. Biểu đồ đang chọn "Tổng tài sản" thì phần này giải thích tổng tài sản và bỏ các dòng về nợ.

| Dòng | Nội dung |
|---|---|
| Tài sản ròng đầu kỳ | Ở ngày đầu. Có nợ thì ghi thêm tài sản và nợ của ngày đó |
| Tiền vào trừ tiền ra | "Góp, gửi, mua" trừ "Rút, bán" |
| Cho vay thêm, trừ gốc đã thu | Chỉ hiện khi khác 0 |
| Lãi tiền gửi | Lãi dồn trong kỳ |
| Thay đổi nghĩa vụ nợ | Gồm "Vay mới", "Đã trả gốc", "Lãi vay đến hạn chưa trả". Chỉ hiện khi có nợ |
| Số dư đầu kỳ của khoản định kỳ | Các tháng được tính mà không có giao dịch. Chỉ hiện khi có |
| Ghi bù cho ngày trước kỳ | Chỉ hiện khi khác 0 |
| Lãi/lỗ đầu tư và điều chỉnh khác | Phần còn lại. App không lưu lịch sử giá nên không tách riêng được. Không có khoản nào theo giá thị trường thì ghi "Điều chỉnh khác" |
| Tài sản ròng hiện tại | Tổng các dòng trên, đúng bằng số đang hiện |

- Tái tục, chuyển giữa các mục tiêu và tiền chờ gộp không tính là tiền mới. Bán khoản này mua khoản khác thì tiền vào và tiền ra bù nhau.
- Có ghi chú số lãi hoặc lỗ đã chốt trong kỳ. Số này tính từ lúc mua, nên có thể gồm phần tăng giảm trước kỳ.
- Nợ không có ngày bắt đầu riêng. App coi nợ bắt đầu một tháng trước kỳ trả đầu tiên, hoặc từ ngày ghi vào app nếu ngày đó sớm hơn (`debtChange`, `lib/debts.ts`).
- Có trạng thái đang tải, lỗi và chưa đủ dữ liệu.

## 3. Cần xử lý

Một danh sách chung cho mọi việc (`features/dashboard/attention.ts`, `AttentionCard.tsx`). Tính lại từ dữ liệu, không lưu gì. Không có việc: "Hiện không có việc nào cần xử lý".

- 3 mức: "Cần làm ngay" (thiếu tiền, đến hạn hôm nay hoặc quá hạn), "Sắp đến hạn", "Nên xem lại" (không có hạn).
- Sắp theo mức, thiếu kế hoạch lên đầu, rồi theo ngày và số tiền. Hiện 2 việc đầu, phần còn lại sau "Xem thêm {n} việc". Nút này ghi cả số việc cần làm ngay đang bị ẩn.
- Khi thẻ khoản đầu tiên hoặc thẻ "không còn tài sản" đang hiện, không ghi "Hiện không có việc nào cần xử lý".

| Việc | Khi nào | Nút |
|---|---|---|
| Kế hoạch tháng này thiếu tiền | Đã phân bổ nhiều hơn thu nhập | "Điều chỉnh" → `/planning?adjust=1` |
| Khoản góp chưa ghi nhận (đã góp một phần thì ghi "khoản chưa góp đủ") | 7 ngày cuối tháng | "Ghi nhận" → `/planning` |
| Tiền gửi có kỳ hạn, sổ tích luỹ | Còn ≤ 7 ngày hoặc đã đáo hạn (`lib/maturity.ts`). Một sổ tích luỹ là 1 dòng | "Xử lý" → luồng đáo hạn (`txMaturity*`, xem spec giao dịch) |
| Trả nợ | Sắp đến hạn hoặc quá hạn. Số tiền là phần kỳ đó còn thiếu | "Ghi trả nợ" → chi tiết nợ |
| Thu tiền cho vay | Sắp đến hạn hoặc quá hạn | "Xử lý" |
| Phí bảo hiểm | Còn ≤ 30 ngày | "Xử lý" → chi tiết bảo hiểm |
| Số CCQ còn ước tính | Trong 7 ngày kể từ ngày mua | "Cập nhật" → form sửa |
| Mục tiêu chậm | "Có nguy cơ chậm", "Chậm tiến độ" hoặc quá hạn | "Xem" → tab Dự báo của mục tiêu (`/dashboard?goal=…&tab=forecast`) |
| Giá quỹ đã cũ | Quỹ đang giữ có giá cũ hơn 7 ngày | "Cập nhật" → `/funds` |
| Giá vàng đã cũ hoặc chưa có | Đang giữ vàng, giá cũ hơn 7 ngày hoặc thiếu | "Cập nhật" → `/settings` |

- Từ 2 sổ cùng mục tiêu đã đến lúc xử lý và đáo hạn gần nhau (7 ngày): có dòng nhắc và nút "Gộp lại" (`lib/mergeCluster.ts`). Sổ tích luỹ và sổ đang thế chấp không được tính.

## 4. Chưa phân bổ

- Khối thu gọn/mở được. Liệt kê khoản chưa gắn mục tiêu. Tiết kiệm định kỳ không hiện ở đây.
- Bấm một dòng (`asHoldingActions`): "Gán vào Mục tiêu", "Bán" hoặc "Rút" (quỹ, ngân hàng, vàng), "Sửa" (trừ cổ phiếu), "Lịch sử giao dịch" (chỉ quỹ).
- "Chọn nhiều khoản" (khi có từ 2 khoản) → "Gán" nhiều khoản một lúc.
- Hộp tuỳ chọn của khoản ghi lãi/lỗ chưa thực hiện và đã thực hiện (nếu có).
- Gán (`asAssign`): chọn mục tiêu, thấy số còn lại và % của từng mục tiêu, cùng số với Tổng quan (`GET /api/v1/savings-goals` dùng chung `buildDashboardOverview`). Chưa có mục tiêu nào thì có nút "Tạo mục tiêu"; tạo xong quay lại với mục tiêu đó đã chọn (`NoGoalsYet.tsx`).
- Lịch sử quỹ (`asFundHistory`): giá trị hiện tại, lãi/lỗ chưa và đã thực hiện, "Giá vốn còn giữ", số CCQ, NAV, các lần mua.

## 5. Hoạt động gần đây

5 giao dịch mới nhất (gồm cả kỳ gửi đã đóng), tổng số, "Xem tất cả" mở sổ giao dịch. Bấm một dòng mở chi tiết giao dịch. Khoản tính cho tháng khác tháng của ngày giao dịch thì ghi thêm "Kế hoạch {tháng}". Lần mua DCA mới dự kiến, chưa ghi nhận thì không hiện. Có trạng thái trống và lỗi.

## 6. Mục tiêu: danh sách và tạo mới

**Thẻ:** tên, % tiến độ, mục tiêu, giá trị hiện tại, thanh tiến độ, lãi/lỗ, số giao dịch, nhãn tình trạng hoặc "Quá hạn". Mục tiêu đã hoàn thành ở khối riêng.
**Sắp xếp:** Thủ công (mặc định), Tiến độ ↓, Tiến độ ↑, Tên A–Z. Không được lưu lại sau khi tải lại trang.
**Tiến độ** (`lib/goalProgress.ts`) = min(giá trị tính tiến độ / mục tiêu, 100%), 1 số lẻ. Chỉ ghi "100%" khi đã đủ thật; đã có tiền thì không ghi 0%. Vượt mục tiêu thì ghi "Vượt mục tiêu {số tiền}". Khoản rút đánh dấu vẫn tính vào tiến độ làm giảm tài sản nhưng không giảm tiến độ; thẻ ghi rõ phần đã rút này.

**Nhãn tình trạng** (`lib/goalForecast.ts`): chỉ có khi mục tiêu có số tiền, có hạn, chưa hoàn thành và đọc được kế hoạch.
- Dự kiến = giá trị hiện tại + số góp theo kế hoạch mỗi tháng × số tháng còn lại. Lợi suất giả định 0%.
- Số góp theo kế hoạch = DCA quỹ + tiết kiệm định kỳ đang có hiệu lực trong tháng. Điều chỉnh riêng một tháng không tính.

| Nhãn | Khi |
|---|---|
| Đã đạt mục tiêu | Giá trị hiện tại ≥ mục tiêu |
| Đúng tiến độ | Dự kiến ≥ 100% mục tiêu |
| Có nguy cơ chậm | Dự kiến từ 90% đến dưới 100% |
| Chậm tiến độ | Dự kiến dưới 90%, hoặc đã qua hạn |

Trên thẻ, mục tiêu qua hạn chỉ hiện "Quá hạn".

### Tạo mục tiêu (`asGoalCreate`, `asGoalCreateM`)
| Trường | Quy tắc |
|---|---|
| Tên | Bắt buộc. Trùng tên → lỗi 409 |
| Số tiền mục tiêu | Bắt buộc, lớn hơn 0. Để trống lúc đầu, có 4 gợi ý bấm nhanh (50 triệu, 100 triệu, 500 triệu, 1 tỷ) |
| Hạn (tháng) | Tuỳ chọn. Không được ở quá khứ |
| Biểu tượng | 5 lựa chọn, mặc định "target" |
| Thêm vào kế hoạch tháng | Chỉ hiện khi có số tiền và hạn |

- Nút lưu ghim ở chân form. Trên mobile, form co lại theo bàn phím.
- Đã nhập dở mà bấm ✕, Escape hoặc ra ngoài thì hỏi "Bỏ những gì vừa nhập?". Nút "Huỷ" không hỏi.
- Cần tiết kiệm mỗi tháng = mục tiêu / số tháng còn lại.
- Chọn thêm vào kế hoạch: gọi tiếp `POST /api/v1/recurring-savings`. Nếu bước này lỗi, mục tiêu vẫn được tạo, có nút "Thử thêm lại".
- API: `POST /api/v1/savings-goals`. API vẫn nhận mục tiêu không có số tiền; chỉ form bắt buộc.

## 7. Chi tiết mục tiêu

Artboard: `asGoalDetail[M]`, `asGoalCalc[M]`, `asGoalHistory[M]`, `asGoalCompleted`.
Desktop: cột phải. Mobile: sheet toàn màn hình. Mục tiêu không tồn tại: tải lại 1 lần, rồi báo "Không tìm thấy mục tiêu này…".

**Nội dung:** giá trị hiện tại, mục tiêu, hạn, % (nhãn quá hạn nếu qua hạn chưa đạt), "Vốn đưa vào", "Lãi/lỗ từ trước đến nay", Tỷ suất; "Chi tiết lãi/lỗ và vốn" (như mục 2, tính riêng cho mục tiêu: tiền từ mục tiêu khác chuyển sang là vốn đưa vào, tiền chuyển đi là "Đã chuyển ra khỏi mục tiêu"); "Thêm vào mục tiêu"; "Thêm khoản tiết kiệm định kỳ" (mở form định kỳ, chọn sẵn mục tiêu này); Cơ cấu; thẻ Sức mua; 3 tab. Mục tiêu đã hoàn thành: hiện "Giá trị khi hoàn thành", không có dòng lãi/lỗ và nút thêm.

**Tab Tài sản:** chip "Đang chờ gộp" (có "Bỏ chờ gộp"), danh sách khoản. Mỗi khoản ghi lãi/lỗ chưa thực hiện và đã thực hiện. Dòng của các tháng định kỳ cũ ghi "Số dư đầu kỳ · từng tháng ở mục Lịch sử", chỉ đọc. Tuỳ chọn mỗi khoản (`asHoldingInGoal`): Xử lý đáo hạn, Lịch sử giao dịch, Sửa, Rút tiền/Bán, "Bỏ gán mục tiêu" (`asUnassign`); sổ tích luỹ có "Nạp thêm".

**Tab Dự báo** (`GoalForecast.tsx`, `lib/goalForecast.ts`)
- Ô "Nếu tôi đóng góp mỗi tháng" mở ra với số góp theo kế hoạch. Nhập số khác chỉ để mô phỏng, không lưu; có nút quay lại số theo kế hoạch.
- Nút "Tối thiểu" = số cần góp, làm tròn lên 1.000 ₫.
- Số dự kiến làm tròn đến 1.000 ₫; số cần góp mỗi tháng làm tròn lên 1.000 ₫. Thẻ "Cần xử lý" dùng cùng cách làm tròn.
- Kết quả: nhãn tình trạng, tháng dự kiến hoàn thành (trễ, đúng hay sớm hạn), còn thiếu hiện nay, tháng còn lại, giá trị dự kiến tại hạn, phần thiếu hoặc dư, cần góp mỗi tháng.
- Số tháng để đạt = làm tròn lên (còn thiếu / số góp).
- Chọn được "Giá hôm nay" hoặc "Giá tương lai" (tính lạm phát).
- Không có hạn: báo mục tiêu chưa có thời hạn và đang giả định số tháng. Chọn 6, 12, 24, 36 hoặc 60 tháng (mặc định 12). Giả định này không được lưu (`GoalAssumedDeadline.tsx`).
- Có dòng kế hoạch dừng trước hạn thì cảnh báo. Đã qua hạn thì nhắc đặt thời hạn mới.

**Tab Lịch sử:** các giao dịch, tên theo loại (Mua quỹ, Gửi tiết kiệm, Tất toán…). Kỳ gửi đã đóng ghi "Đã tái tục". Lần tái tục ghi rõ gốc chuyển tiếp, lãi nhập gốc và tiền thêm vào. Mỗi tháng trong số dư đầu kỳ là một dòng, có nút "Bỏ khỏi số dư đầu kỳ" và "Hoàn tác" trong 8 giây (`OpeningBalance.tsx`). Tháng đã được một khoản gửi thay hết thì không còn dòng này. `/dashboard?goal=…&tab=history` mở thẳng tab này.

**Thẻ Sức mua** (`lib/inflation.ts`)
- Lạm phát: của mục tiêu → của người dùng → mặc định 4%.
- Giá tương lai = mục tiêu × (1 + r)^(số tháng/12).
- Có hạn: giá tương lai, phần thiếu, kịch bản 3/4/5%. Không hạn: mốc 1, 3, 5, 10 năm.

**Dữ liệu:** tối đa 200 giao dịch mỗi lần tải (`useGoalDetailData.ts`).

### Tuỳ chọn mục tiêu (`asGoalActions`)
- **Sửa** (`asGoalEdit`): desktop sửa tên, số tiền, hạn; mobile chỉ sửa tên và số tiền. Số tiền được để trống. `PATCH /api/v1/savings-goals/{id}`.
- **Xoá** (`asGoalDelete`): tài sản được giữ lại và chuyển về "Chưa phân bổ". Còn tiền chờ gộp thì không xoá được (409). `DELETE …/{id}`.
- **Tất toán & hoàn thành** (`asGoalFinish`, `asGoalBlocked`)
  - `GET …/finish` trả về các khoản và lý do chặn: tiết kiệm định kỳ còn hiệu lực, quỹ đang DCA vào, tiền chờ gộp, khoản ghi ngày tương lai, sổ đã hẹn chuyển sổ kế nhiệm.
  - Nhập số tiền thực nhận cho **từng** khoản (vàng: giá mỗi chỉ).
  - Dưới 100% thì hỏi xác nhận thêm.
  - `POST …/finish`. Dữ liệu đã đổi → 409.
  - Mục tiêu giữ lại giá trị và % lúc hoàn thành.
- **Mở lại** (mục tiêu đã hoàn thành): `POST …/reopen`.

## Chưa chắc / cần xác nhận
- Số trong prototype là số mẫu tính tay. Thẻ Sức mua và Dự báo có thể lệch làm tròn.
- Thanh menu trong prototype không có badge và nút "Thu gọn menu" như app thật.

## Phát hiện khi đọc code
- Lỗi từ server là tiếng Anh và được hiện thẳng cho người dùng tiếng Việt (`CreateGoalSheet.tsx`, `FinishGoalSheet.tsx`, form sửa mục tiêu).
- Trên mobile, form sửa mục tiêu không có ô hạn (`goalDetailDialogs.tsx`, `EditGoalSheet`), trong khi tab Dự báo nhắc người dùng sửa mục tiêu để đặt thời hạn mới.
- Desktop, khối Chưa phân bổ: tải danh sách mục tiêu lỗi thì vẫn báo chưa có mục tiêu nào (`UnallocatedSection.tsx`). Sheet gán trên mobile có "Thử lại".
- Hộp xác nhận bỏ gán nói có thể gán lại "từ trang Kế hoạch" (`goalDetailDialogs.tsx`), nhưng việc gán nằm ở khối Chưa phân bổ trên Tổng quan.
