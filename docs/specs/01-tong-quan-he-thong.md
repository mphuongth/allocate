# 01. Tổng quan hệ thống Cairn

Tài liệu này được viết từ code. Màu, layout và chuỗi chữ lấy từ code. Số liệu trong prototype là dữ liệu giả.

## 1. Sản phẩm
Cairn là app quản lý tài sản và lập kế hoạch tài chính cá nhân. Ngôn ngữ: tiếng Việt (mặc định) và tiếng Anh. Có web desktop, web mobile và cài như app (PWA: web app cài được lên màn hình chính).

## 2. Kiến trúc
| Lớp | Nội dung | Nơi trong code |
| --- | --- | --- |
| Giao diện | Next.js App Router, React | `app/`, `components/` |
| Domain | Hợp đồng dữ liệu, model màn hình | `features/` |
| Logic thuần | Tiền, lãi, ngày, gộp sổ | `lib/` |
| API | Route handler | `app/api/**` |
| Dữ liệu | Supabase (Postgres + Auth), RLS (mỗi người chỉ đọc dòng của mình) | `supabase/migrations/` |
| Đa ngôn ngữ | next-intl | `messages/vi.json`, `en.json` |
| Hosting | Vercel, vùng `hnd1`, 2 cron | `vercel.json` |

Quy tắc phụ thuộc: tầng dưới không được import từ `app/` (`docs/architecture.md`).

## 3. Điều hướng
| Mục | Desktop (sidebar 220px, thu gọn còn 64px) | Mobile (thanh tab dưới) | Route | Artboard |
| --- | --- | --- | --- | --- |
| Tổng quan | Có, kèm badge số việc cần xử lý | Có, kèm badge | `/dashboard` | `Main.dc.html`, `M-Dashboard.dc.html` |
| Giao dịch | Mở hộp thoại đè lên trang hiện tại | Mở sheet (tấm trượt từ dưới) | không có route | `Ledger.dc.html`, `M-Ledger.dc.html` |
| Thêm giao dịch | (nút trong trang) | Nút + ở giữa thanh tab | không có route | `AddTx.dc.html`, `M-AddTx.dc.html` |
| Kế hoạch | Có | Có | `/planning` | `Planning.dc.html`, `M-Planning.dc.html` |
| Quỹ đầu tư | Có | Có | `/funds` | `Funds.dc.html`, `M-Funds.dc.html` |
| Cài đặt | Có | Có | `/settings` | `Settings.dc.html`, `M-Settings.dc.html` |

- `/assets` chỉ chuyển hướng sang `/dashboard`.
- Địa chỉ một mục tiêu: `/dashboard?goal=…`.
- Cuối sidebar: avatar, tên, email, nút thu gọn menu (`components/navigation/Sidebar.tsx`).
- Badge ở Tổng quan: đếm số mục trong thẻ "Cần xử lý" (`features/dashboard/attention.ts`): kế hoạch bị thiếu tiền, khoản góp chưa làm trong 7 ngày cuối tháng, sổ đáo hạn, nợ và khoản cho vay quá hạn hoặc sắp đến hạn, bảo hiểm đến hạn trong 30 ngày, lệnh mua dùng NAV ước tính, mục tiêu có nguy cơ trễ hoặc đang chậm, giá quỹ hoặc giá vàng cũ hơn 7 ngày.
- Badge lấy số từ sự kiện của dashboard. Ở trang khác thì gọi `GET /api/v1/dashboard/overview`; cách này không tính các mục của kế hoạch tháng. Lỗi thì ẩn (`components/navigation/useMaturingDepositsCount.ts`).
- Mở màn hình mới thì trang ở đầu. Chỉ Back/Forward của trình duyệt mới về lại vị trí cuộn cũ (`components/layout/useMainScroll.ts`).
- Tài khoản dùng thử có thanh thông báo ở đầu trang (`components/layout/DemoBanner.tsx`, xem spec 02).

## 4. Phiên đăng nhập và bảo mật (`proxy.ts`)
- Trang công khai: `/`, `/privacy`, `/terms`, `/auth/*`.
- Đã đăng nhập mà vào `/auth/login` hoặc `/auth/signup`: chuyển tới `next` hoặc `/dashboard`. Trang `/` cũng chuyển tới `/dashboard`.
- Chưa đăng nhập mà vào trang khác: chuyển tới `/auth/login`. Chỉ `/dashboard?goal=…` được giữ lại trong `next`.
- `next` chỉ nhận đường dẫn cùng origin (`lib/nextPath.ts`).
- `/api/*` không qua middleware. Mỗi route tự kiểm tra và trả 401.
- Production có CSP (chính sách chặn script lạ) với nonce mỗi request (`lib/csp.ts`). Header tĩnh: HSTS, nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy (`next.config.ts`).
- Phiên kết thúc khi đang mở trang (đăng xuất ở tab khác, hoặc API trả 401): hộp thoại chặn "Phiên đăng nhập đã kết thúc", không tắt được. Nút "Đăng nhập lại" tới `/auth/login?expired=true&next=…` (`SessionExpiredGate.tsx`, `lib/sessionExpiry.ts`). Artboard: `publicSessionExpired.dc.html`.

## 5. PWA và offline (`public/sw.js`, `app/manifest.ts`)
- Manifest: `start_url` `/dashboard`, `standalone`, dọc, màu nền `#0F2A4A`.
- Service worker chỉ đăng ký ở production. Khi có bản mới, trang tự tải lại một lần.
- `/api/v1/*` (GET): ưu tiên mạng, chờ tối đa 30 giây, sau đó dùng cache không quá 24 giờ. Không có cache thì trả 503.
- Điều hướng trang: ưu tiên mạng, rồi cache, rồi `/~offline`.
- File tĩnh, ảnh, font: ưu tiên cache.
- Cache tách theo tài khoản. Đăng xuất hoặc đổi tài khoản thì xóa (`lib/clientCache.ts`).
- Mất mạng: thanh "Bạn đang ngoại tuyến — đang xem dữ liệu đã lưu" (mobile: phía trên, trong luồng trang; desktop: cố định ở đáy). Có mạng lại: "Đã có mạng trở lại" trong 3 giây. Artboard: `publicM-OfflineBanner.dc.html`.
- iPad (app Home Screen): có dải `.ios-edge-band` để tránh hiệu ứng mờ che tiêu đề.

## 6. Giao diện (`app/globals.css`)
Breakpoint chính: `md` (768px) tách mobile và desktop. Cài đặt chia 2 cột từ `lg`. Font: Be Vietnam Pro.

Mỗi màu tín hiệu có một nghĩa và luôn đi kèm dấu, icon hoặc chữ. Component chỉ dùng token, giá trị sáng và tối nằm chung ở `app/globals.css`.

| Token | Sáng | Tối | Dùng cho |
| --- | --- | --- | --- |
| `--c-canvas` | `#f7f6f2` | `#0a0a0a` | Nền trang |
| `--c-card` / `--c-card-2` | `#ffffff` / `#f0eee7` | `#161616` / `#222222` | Thẻ / nền phụ |
| `--c-line` / `--c-line-strong` | `#e3e1d9` / `#cbc8bc` | `#2a2a2a` / `#3a3a3a` | Viền |
| `--c-field` / `--c-field-line` | `#fcfbf9` / `#87857a` | `#1c1c1c` / `#757575` | Nền / viền ô nhập |
| `--c-ink` / `--c-ink-2` | `#202a33` / `#3a4650` | `#f5f5f5` / `#d4d4d4` | Chữ chính / chữ phụ đậm |
| `--c-muted` / `--c-muted-2` | `#59636b` / `#5f6971` | `#a3a3a3` / `#949494` | Chữ phụ |
| `--c-navy` | `#122b45` | `#8ab4e8` | Liên kết, mục đang chọn, viền focus |
| `--c-btn-primary` / `--c-btn-ink` | `#122b45` / `#ffffff` | `#8ab4e8` / `#0b1a2b` | Nền / chữ nút chính |
| `--c-disabled` / `--c-disabled-ink` | `#e6e4dd` / `#59636b` | `#2c2c2c` / `#a3a3a3` | Nút bị tắt |
| `--c-panel` | `#122b45` | `#122b45` | Mảng nền navy (chữ trên đó dùng nhóm `--c-on-navy-*`) |
| `--c-progress` | `#122b45` | `#7ed9b8` | Phần đã đạt của thanh tiến độ |
| `--c-track` / `--c-track-soft` | `#e3e1d9` / `#f0eee7` | `#404040` / `#404040` | Nền thanh tiến độ |
| `--c-pos` / `--c-neg` / `--c-warn` | `#08795b` / `#b42332` / `#946015` | `#34d399` / `#f87171` / `#fbbf24` | Lãi / lỗ / cảnh báo |
| `--c-pos-fill` / `--c-neg-fill` / `--c-warn-fill` | `#08795b` / `#b42332` / `#946015` | như bản sáng | Nền đặc dưới chữ trắng |
| `--c-flow` | `#44546a` | `#b6c2d1` | Chiều giao dịch: mua, bán, gửi, rút. Không dùng xanh/đỏ |

| Loại tài sản (`--c-accent-*`) | Sáng | Tối |
| --- | --- | --- |
| Quỹ `fund` | `#2f5f9e` | `#8fb4e3` |
| Tiết kiệm `bank` | `#176b73` | `#74c2c9` |
| Cổ phiếu `stock` | `#4a5585` | `#a9b3de` |
| Bảo hiểm `insurance` | `#5d4391` | `#b7a4dd` |
| Nợ `debt` | `#8f4a26` | `#dba07e` |
| Chi cố định `fixed` | `#7a6652` | `#d3b48e` |
| Khác `other` | `#626c74` | `#a3adb6` |

| Loại quỹ | Sáng | Tối |
| --- | --- | --- |
| Cổ phiếu | `#7a4676` | `#d8a3d4` |
| Trái phiếu | `#4f5d6b` | `#94a3b8` |
| Cân bằng | `#55692a` | `#a3e635` |
| Vàng | `#786618` | `#fbbf24` |
| ETF | `#3a6a85` | `#22d3ee` |

Bo góc: thẻ 16px, điều khiển 10px. Viền focus: 2px `--c-navy`. Nút icon nhỏ dùng class `.hit-44` để vùng chạm đủ 44px.

Chế độ tối: class `.dark` trên `<html>`. Lựa chọn lưu ở `localStorage.theme`; không lưu nghĩa là theo hệ thống. Landing luôn ở chế độ sáng.

## 7. Quy tắc chung
- Múi giờ nghiệp vụ duy nhất: `Asia/Ho_Chi_Minh`. Dùng `lib/dates` (`todayIso`, `businessYearMonth`, `businessTodayDate`, `daysUntilIso`, `addMonths`). ESLint chặn cách lấy ngày theo UTC hoặc theo giờ của máy.
- Ngày hiện dạng dd/mm/yyyy, tháng dạng mm/yyyy. Ô chọn ngày (`components/ui/DateInput.tsx`) luôn hiện dạng này, dù trình duyệt dùng ngôn ngữ nào; giá trị lưu là ISO. Khi gõ phím, ô hiện các phần nhập của trình duyệt.
- Số và tiền (`lib/formatters.ts`): tiền dạng "1.000.000 ₫"; dạng gọn "15,5 triệu ₫", "1,2 tỷ ₫" (tiếng Anh "15.5M ₫"); NAV 2 số lẻ; phần trăm lãi/lỗ có dấu và 2 số lẻ; vàng tối đa 3 số lẻ, ví dụ "0,25 chỉ". Tiếng Việt dùng dấu phẩy thập phân, tiếng Anh dùng dấu chấm.
- Số chứng chỉ quỹ (CCQ) làm tròn theo từng quỹ (`lib/fundUnits.ts`): mặc định 2 số lẻ, làm tròn gần nhất; ETF là số nguyên; SSISCA và quỹ của VCBF 2 số lẻ, làm tròn xuống.
- Lãi/lỗ tính từ dòng tiền thật (`lib/profit.ts`, công thức ở spec 03). Tổng của nó có một tên duy nhất ở mọi màn hình: "Lãi/lỗ từ trước đến nay" (`lib/profitLabels.ts`).
- Giờ của giá là lúc Cairn **ghi nhận** giá, không phải lúc quỹ công bố NAV. Bản thử (biến `NEXT_PUBLIC_SAMPLE_PRICES`) dùng giá mẫu cố định và mọi câu chữ về giá đều nói rõ điều đó (`lib/priceSource.ts`).
- Tiền thưởng được theo dõi riêng, không cộng vào tổng tài sản. Nó chỉ tới tài sản qua giao dịch hoặc lần trả nợ mà nó trả tiền (spec 04).
- Một khoản định kỳ chỉ được tính cho tháng khi đã ghi nhận. Khoản góp được tính cho tháng của ngày giao dịch, trừ khi người dùng chọn tháng khác (`plan_month`, `lib/planPeriod.ts`).
- Ngôn ngữ lưu ở cookie `locale` (1 năm). Giá trị lạ thì về `vi`.
- Tỉ lệ lạm phát mặc định 4%/năm (`lib/inflation.ts`). Ngưỡng gửi lại sổ mặc định 8%/năm (`lib/renewThreshold.ts`).
- Giá tự đồng bộ: vàng `0 2 * * *` UTC (09:00 VN), NAV `0 11 * * *` UTC (18:00 VN). Cron xác thực bằng `CRON_SECRET`.
- Giới hạn tần suất: làm mới NAV 5 lần/phút, giá vàng 10 lần/phút, xuất PDF 10 lần/phút. Không kiểm tra được giới hạn thì từ chối (503).

## 8. Mô hình dữ liệu (tóm tắt từ migrations)
| Nhóm | Bảng |
| --- | --- |
| Mục tiêu, giao dịch | `savings_goals`, `investment_transactions` (loại `fund/bank/stock/gold`), view `active_investment_transactions`, view kiểm toán rút `withdrawal_ledger_audit`, `withdrawal_ledger_replay` |
| Quỹ, giá | `funds` (NAV, tự đồng bộ), `gold_price_settings`, `banks` |
| Kế hoạch tháng | `monthly_plans` (lương), `fixed_expenses`, `fixed_expense_overrides`, `plan_other_expenses`, `recurring_savings`, `recurring_saving_overrides`, `recurring_saving_fulfillments`, `recurring_amount_history` (mức tiền các tháng cũ), `recurring_off_periods` (tháng chưa bắt đầu, tạm dừng, đã kết thúc), `recurring_opening_balances` (số dư đầu kỳ của khoản định kỳ, xem dưới), `opening_balance_deposits` (khoản gửi nào thay cho bao nhiêu tiền của tháng nào trong số dư đầu kỳ), `plan_dca_skips`, `plan_dca_amounts` (số tiền đầu tư định kỳ dự kiến theo tháng và quỹ) |
| Bảo hiểm | `insurance_members`, `insurance_savings`, `plan_excluded_insurance_members`, `plan_insurance_member_overrides` |
| Nợ, cho vay | `debts`, `debt_payments`, `loans_given`, `loan_receipts` |
| Thử thách tiết kiệm | `savings_challenges`, `savings_challenge_days` |
| Tiền thưởng, quyết toán thuế | `bonuses`, `bonus_year_totals` (năm chỉ nhớ số tổng), `bonus_tracking` (năm bắt đầu theo dõi, số còn lại lúc đó), `bonus_uses` (các khoản sử dụng), `tax_settlements` |
| Khác | `user_settings`, `net_worth_snapshots`, `*_rate_limit`, `health_check` |

Cột đáng chú ý:
- `investment_transactions`: `plan_month` (tháng được tính), `recurring_saving_id` (khoản định kỳ), `fee_vnd`, `tax_vnd`, `gold_kind` (`bar/ring/other`), `moved_to_fund_tx_id` (lệnh mua được trả bằng tiền bán này).
- `recurring_savings`: `product`, `auto_counted_through` (chỉ còn được đọc khi bảng `recurring_opening_balances` chưa có).
- `loan_receipts`: `principal_vnd` (phần gốc của lần nhận, cố định từ lúc ghi).
- `debt_payments`: `kind` (`installment` trả kỳ, `extra_principal` trả thêm gốc; trống = lần trả cũ, tính là một kỳ), `interest_vnd` (lãi theo sao kê), `closes_period` (bên cho vay xác nhận kỳ đã đủ).
- `bonuses`: `bonus_year` (năm thưởng, có thể khác năm nhận), `tax_done`, `in_year_total` (đã nằm trong tổng năm nhập tay). Cột `tax_at_receipt` còn trong database nhưng app không hiện nữa.
- `bonus_uses`: gắn với nhiều nhất một giao dịch (`transaction_id`) hoặc một lần trả nợ (`payment_id`); xoá giao dịch đó thì dòng này mất theo.
- `tax_settlements`: `tax_year` (năm quyết toán), `kind` (`deduction` bị trừ, `refund` được hoàn), `pay_year` và `pay_month` (kỳ lương, có thể trống), `income_status` (`adjusted`, `included`, `pending`, `history`, xem spec 04), `bonus_id`, `income_before_vnd` (thu nhập trước quyết toán đã từng xác nhận).

**Số dư đầu kỳ** (`recurring_opening_balances`, `lib/openingBalances.ts`). Trước đây, các tháng cũ của khoản tiết kiệm định kỳ được tính là đã để dành mà không cần giao dịch. Migration `20270102000001` ghi mỗi tháng đó thành một dòng cố định, một lần duy nhất.
- Sửa, bỏ qua hoặc xoá khoản định kỳ không làm đổi số này.
- Ghi nhận một tháng đã có trong số dư đầu kỳ: người dùng nói đó là tiền mới (cộng thêm) hay chính là tiền đã có (spec 05). Nếu là tiền đã có, số tiền chuyển từ số dư đầu kỳ sang khoản gửi, tổng của hai bên giữ nguyên. Khoản gửi lấy hết thì dòng của tháng đó còn 0 và không hiện nữa. Xoá khoản gửi thì số tiền trở lại số dư đầu kỳ.
- Người dùng chỉ đọc được, và bỏ ra hoặc đưa lại từng tháng (`removed_at`). Không tạo, xoá hay tự sửa số tiền được: RLS và trigger trong database chặn. Số tiền chỉ đổi qua các hàm ghi nhận và sửa khoản gửi ở dưới.
- Xoá khoản định kỳ hoặc mục tiêu thì dòng này vẫn còn.

Hàm trong database. Mỗi hàm lưu tất cả hoặc không lưu gì:

| Hàm | Việc |
| --- | --- |
| `record_transfer` | Ghi lệnh bán và lệnh mua của một lần chuyển |
| `edit_sale` | Sửa lệnh bán và mọi lệnh mua nó trả tiền |
| `undo_whole_move` (trigger) | Xoá một phía của lần chuyển thì xoá cả lần chuyển, gồm mọi quỹ được chia |
| `record_over_opening_balance`, `edit_over_opening_balance` | Ghi hoặc sửa khoản gửi thay cho số dư đầu kỳ |
| `set_recurring_off`, `resume_recurring` | Dừng và mở lại khoản định kỳ |
| `record_from_bonus` | Ghi giao dịch hoặc lần trả nợ, và trừ tiền thưởng |
| `set_bonus_year_total` | Lưu tổng thưởng của một năm |
| `set_plan_income`, `edit_settlement_with_income` | Lưu thu nhập tháng cùng câu trả lời về quyết toán thuế |

Trigger của database giữ số dư tiền thưởng không âm ở bất kỳ ngày nào, và thực nhận của một khoản thưởng không nhỏ hơn 0. Kiểm tra chạy lúc lưu xong cả thao tác.

API về thay đổi tài sản và kế hoạch:

| API | Việc |
| --- | --- |
| `GET /api/v1/dashboard/change?range=` | Vì sao tài sản ròng (hoặc tổng tài sản) thay đổi trong kỳ. Không có số liệu đầu kỳ thì `opening` là `null` (`lib/assetChange.ts`) |
| `GET /api/v1/dashboard/history?range=` | Các ngày đã ghi lại: tổng tài sản, và tài sản ròng nếu đọc được nợ. Không dựng thêm ngày |
| `GET /api/v1/recurring-opening-balances?month=`, `PATCH …/{id}` | Số dư đầu kỳ của một tháng; bỏ ra (`removed: true`) hoặc đưa lại |
| `PATCH /api/v1/debts/{id}/payments/{paymentId}` | Sửa ngày, số tiền, loại khoản trả, lãi theo sao kê, xác nhận đóng kỳ. Trả quá số nợ thì 400 |
| `GET/PATCH /api/v1/investment-transactions/{id}/sale` | Đọc và sửa một lần bán, rút hoặc chuyển tài sản. Dữ liệu đã đổi từ lúc mở thì 409 `changed` |
| `GET /api/v1/investment-transactions/{id}/opening-balance` | Khoản gửi này thay cho bao nhiêu tiền của số dư đầu kỳ, và giao dịch nào đang dựa vào nó |
| `/api/v1/bonuses[/{id}]`, `/bonuses/tracking`, `/bonuses/uses[/{useId}]`, `/bonuses/year-totals/{year}` | Tiền thưởng (spec 04) |
| `/api/v1/tax-settlements[/{id}]` | Quyết toán thuế qua lương (spec 04) |
| `GET /api/v1/dca-plans`, `PUT/DELETE …/{fundId}` | Kế hoạch đầu tư định kỳ của từng quỹ. Xoá khi đã có lệnh mua ghi nhận thì trả 409 `has_records` |
| `/api/v1/monthly-plans/{id}/dca-amounts[/{fundId}]` | Số tiền dự kiến của riêng một tháng |
| `POST /api/v1/recurring-off` | Tạm dừng, kết thúc hoặc mở lại khoản định kỳ. Trả 409 `month_recorded` khi tháng đã ghi nhận |

Bảng trong danh sách có thể đã đổi cột ở migration sau.

## Chưa chắc / cần xác nhận
- Cấu hình Supabase production (độ dài mật khẩu, bật xác nhận email) không nằm trong repo. `supabase/config.toml` chỉ áp dụng cho local.

## Phát hiện khi đọc code
1. ~~Thanh offline che thanh tab trên mobile.~~ Đã sửa ở #949 (issue #945): trên mobile thanh này nằm trong luồng trang, ở phía trên; desktop vẫn cố định ở đáy.
2. `Header`, `UserMenu`, `ThemeToggleButton`, `Breadcrumb` không bao giờ hiện: cả 4 trang trong `(app)` đều nằm trong `PAGES_WITH_OWN_HEADER` (`AuthenticatedLayout.tsx`). Đây là code thừa. `UserMenu` còn đăng xuất kiểu `global`, khác Cài đặt (`local`).
3. ~~Nút + mobile và nút đóng hộp thoại Cài đặt có nhãn đọc màn hình viết cứng tiếng Anh.~~ Đã sửa: nhãn theo ngôn ngữ đang chọn, "Thêm giao dịch" (`MobileBottomTabs.tsx`) và "Đóng" (`DesktopSettingsView.tsx`).
4. Màu nền `#0F2A4A` trong `app/manifest.ts`, `themeColor` chế độ tối (`app/layout.tsx`) và logo khác token navy `#122b45`.
