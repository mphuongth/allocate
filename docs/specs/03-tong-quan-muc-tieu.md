# Tổng quan và Mục tiêu

Tiền: VND. "Hôm nay" luôn theo giờ Việt Nam (`lib/dates`).
Code chính: `app/assets/DashboardClient.tsx`, `lib/dashboardOverview.ts`, `features/dashboard/`.

## 1. Tổng quan (`/dashboard`)

Artboard: `Main.dc.html` (desktop), `M-Dashboard.dc.html` (mobile).

**Vào từ:** menu "Tổng quan", hoặc `/dashboard?goal=<id>` (mở thẳng một mục tiêu). Menu có badge số việc "Cần xử lý".

**Layout**
- Desktop (từ 768px): tiêu đề "Tổng quan / Xin chào, {tên}", nút "Giao dịch" và "Mục tiêu mới". 2 cột. Cột phải là panel Tài sản ròng; khi chọn mục tiêu hoặc bảo hiểm thì đổi thành chi tiết.
- Mobile: 1 cột. Nút tải báo cáo ở góc phải (ẩn khi tài khoản trống).

**Thứ tự khối (mobile):** Tài sản ròng → Cần xử lý → Thử thách hôm nay → Mục tiêu → thẻ khoản đầu tiên → Đã hoàn thành → Chưa phân bổ → Bảo hiểm → Khoản nợ → Cho vay → Hoạt động gần đây → "NAV cập nhật …".
Desktop giống vậy, trừ Tài sản ròng, "Xuất báo cáo" và "NAV cập nhật" nằm ở cột phải.

**API:** `GET /api/v1/dashboard/overview`, `GET /api/v1/dashboard/history?range=1m|3m|6m|1y|all`, `GET /api/v1/investment-transactions?limit=5`.

| Trạng thái | Hiển thị | Artboard |
|---|---|---|
| Đang tải lần đầu | Skeleton | `asLoading` |
| Trống | Màn giữa trang, không có thanh tiêu đề: 3 thẻ hành động, "Quản lý trong Cài đặt", khối Nợ và Cho vay trống | `asEmpty`, `asEmptyM` |
| Lỗi tải | Thông báo + "Thử lại" | `asError` |
| Lưu xong nhưng tải lại lỗi | "Đã lưu, nhưng số liệu bên dưới chưa cập nhật…" | `asError` |
| Có mục tiêu nhưng chưa có khoản nào | Thẻ "Mục tiêu đã sẵn sàng" | `asFirstInvestmentM` |

**Cache** (`useOverviewData.ts`): hiện cache trước. Trên PWA có kéo để tải lại, và tải lại khi mở lại app sau hơn 30 giây.

## 2. Tài sản ròng

**Công thức** (`lib/dashboardOverview.ts`)
- Tổng tài sản = giá trị các khoản đang giữ + tiết kiệm định kỳ đã đến tháng + tiền "chờ gộp" + **gốc cho vay chưa thu**.
- Tổng nợ = gốc còn lại + lãi đã đến hạn chưa trả.
- Tài sản ròng = Tổng tài sản − Tổng nợ.
- Đã đầu tư = vốn các khoản đang giữ + gốc cho vay chưa thu.
- Lãi/Lỗ = Tổng tài sản − Đã đầu tư.

**Hiển thị:** số lớn (desktop viết gọn, mobile viết đầy đủ), % và số tiền lãi/lỗ, biểu đồ, 5 mốc (mặc định 1Y), KPI (Đã đầu tư, Tổng tài sản; dòng Nợ và Đang cho vay nếu > 0), thanh phân bổ (Quỹ, ETF, Tiết kiệm, Vàng kèm số chỉ, Cổ phiếu). Gốc cho vay không nằm trong thanh phân bổ.

**Biểu đồ:** dùng snapshot mỗi ngày nếu có từ 2 điểm; nếu không, dựng từ ngày giao dịch (`app/api/v1/dashboard/history/route.ts`). Snapshot lưu **Tổng tài sản**, chưa trừ nợ.

## 3. Cần xử lý

- Tiền gửi có kỳ hạn còn ≤ 7 ngày hoặc đã đáo hạn (`lib/maturity.ts`). Sổ tích luỹ gộp thành 1 dòng.
- Nhiều sổ đáo hạn gần nhau trong 1 mục tiêu: nút "Gộp lại".
- Lệnh mua quỹ có số CCQ ước tính: nút "Cập nhật".
- Nút "Xử lý" mở luồng đáo hạn (`txMaturity*`, xem spec giao dịch).

## 4. Chưa phân bổ

- Khối thu gọn/mở được. Liệt kê khoản chưa gắn mục tiêu. Tiết kiệm định kỳ không hiện ở đây.
- Bấm một dòng (`asHoldingActions`): Gán vào Mục tiêu, Bán/Rút, Sửa, Lịch sử giao dịch.
- "Chọn nhiều khoản" → "Gán" nhiều khoản một lúc.
- Gán (`asAssign`): chọn mục tiêu, thấy số còn lại của từng mục tiêu.
- Lịch sử quỹ (`asFundHistory`): NAV, số CCQ, giá mua trung bình, lãi/lỗ, các lần mua.

## 5. Hoạt động gần đây

5 giao dịch mới nhất, tổng số, "Xem tất cả" mở sổ giao dịch. Có trạng thái trống và lỗi.

## 6. Mục tiêu: danh sách và tạo mới

**Thẻ:** tên, % tiến độ, mục tiêu, giá trị hiện tại, thanh tiến độ, lãi/lỗ, số giao dịch. Mục tiêu đã hoàn thành ở khối riêng.
**Sắp xếp:** Thủ công (mặc định), Tiến độ ↓, Tiến độ ↑, Tên A–Z. Không được lưu lại sau khi tải lại trang.
**Tiến độ** = min(giá trị tính tiến độ / mục tiêu, 100%). Khoản rút đánh dấu "vẫn tính vào tiến độ" làm giảm tài sản nhưng không giảm tiến độ.

### Tạo mục tiêu (`asGoalCreate`, `asGoalCreateM`)
| Trường | Quy tắc |
|---|---|
| Tên | Bắt buộc. Trùng tên → lỗi 409 |
| Số tiền mục tiêu | Tuỳ chọn. **Điền sẵn 100.000.000** |
| Hạn (tháng) | Tuỳ chọn. Không được ở quá khứ |
| Biểu tượng | 5 lựa chọn, mặc định "target" |
| Thêm vào kế hoạch tháng | Chỉ hiện khi có số tiền và hạn |

- Cần tiết kiệm mỗi tháng = mục tiêu / số tháng còn lại.
- Chọn thêm vào kế hoạch: gọi tiếp `POST /api/v1/recurring-savings`. Nếu bước này lỗi, mục tiêu vẫn được tạo, có nút "Thử thêm lại".
- API: `POST /api/v1/savings-goals`.

## 7. Chi tiết mục tiêu

Artboard: `asGoalDetail[M]`, `asGoalCalc[M]`, `asGoalHistory[M]`, `asGoalCompleted`.
Desktop: cột phải. Mobile: sheet toàn màn hình. Mục tiêu không tồn tại: tải lại 1 lần, rồi báo "Không tìm thấy mục tiêu này…".

**Nội dung:** giá trị hiện tại, mục tiêu, hạn, % (nhãn quá hạn nếu qua hạn chưa đạt), Đã đầu tư, Lãi/Lỗ, Tỷ suất; "Thêm vào mục tiêu"; "Thêm khoản tiết kiệm định kỳ"; Cơ cấu; thẻ Sức mua; 3 tab.

**Tab Khoản đầu tư:** chip "Đang chờ gộp" (có "Bỏ chờ gộp"), danh sách khoản. Dòng tiết kiệm định kỳ chỉ đọc. Tuỳ chọn mỗi khoản (`asHoldingInGoal`): Xử lý đáo hạn, Lịch sử, Sửa, Rút/Bán, Bỏ gán (`asUnassign`).

**Tab Tính toán** (`goalDetailModel.ts`, `computeGoalCalculator`)
- Còn thiếu = mục tiêu − giá trị hiện tại.
- Tháng còn lại = tháng đến hạn; **không có hạn thì tính là 12**.
- Tối thiểu/tháng = làm tròn lên 1.000 ₫.
- Số tháng để đạt = làm tròn lên (còn thiếu / số góp).
- Chọn được giá hôm nay hoặc giá tương lai (tính lạm phát).

**Thẻ Sức mua** (`lib/inflation.ts`)
- Lạm phát: của mục tiêu → của người dùng → mặc định 4%.
- Giá tương lai = mục tiêu × (1 + r)^(số tháng/12).
- Có hạn: giá tương lai, phần thiếu, kịch bản 3/4/5%. Không hạn: mốc 1, 3, 5, 10 năm.

**Dữ liệu:** tối đa 200 giao dịch mỗi lần tải (`useGoalDetailData.ts`).

### Tuỳ chọn mục tiêu (`asGoalActions`)
- **Sửa** (`asGoalEdit`): tên, số tiền, hạn. `PATCH /api/v1/savings-goals/{id}`.
- **Xoá** (`asGoalDelete`): giao dịch bị bỏ gán. Còn tiền chờ gộp thì không xoá được (409). `DELETE …/{id}`.
- **Tất toán & hoàn thành** (`asGoalFinish`, `asGoalBlocked`)
  - `GET …/finish` trả về các khoản và lý do chặn: tiết kiệm định kỳ còn hiệu lực, quỹ đang DCA vào, tiền chờ gộp, khoản ghi ngày tương lai, sổ đã hẹn chuyển sổ kế nhiệm.
  - Nhập số tiền thực nhận cho **từng** khoản (vàng: giá mỗi chỉ).
  - Dưới 100% thì hỏi xác nhận thêm.
  - `POST …/finish`. Dữ liệu đã đổi → 409.
  - Mục tiêu giữ lại giá trị và % lúc hoàn thành.
- **Mở lại** (mục tiêu đã hoàn thành): `POST …/reopen`.

## Chưa chắc / cần xác nhận
- Số trong prototype là số mẫu tính tay. Thẻ Sức mua và Tính toán có thể lệch làm tròn.
- Thanh menu trong prototype không có badge và nút "Thu gọn menu" như app thật.
- Chưa đọc kỹ form tiết kiệm định kỳ trong chi tiết mục tiêu và luật gộp sổ (`detectMergeClusters`).

## Phát hiện khi đọc code
- Mục tiêu **không có hạn**: tab Tính toán vẫn hiện "Tối thiểu/tháng" và "Tháng còn lại" theo 12 tháng mặc định (`calcDeadlineMonths`). Người dùng không biết số 12 từ đâu ra.
- Form tạo mục tiêu điền sẵn 100.000.000 dù số tiền là tuỳ chọn (`CreateGoalSheet.tsx`). Dễ tạo mục tiêu 100 triệu ngoài ý muốn.
- Lỗi từ server là tiếng Anh và được hiện thẳng cho người dùng tiếng Việt (`CreateGoalSheet.tsx`, `FinishGoalSheet.tsx`).
