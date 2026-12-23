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
| Tổng quan | Có, kèm badge số sổ cần xử lý | Có, kèm badge | `/dashboard` | `Main.dc.html`, `M-Dashboard.dc.html` |
| Giao dịch | Mở hộp thoại đè lên trang hiện tại | Mở sheet (tấm trượt từ dưới) | không có route | `Ledger.dc.html`, `M-Ledger.dc.html` |
| Thêm giao dịch | (nút trong trang) | Nút + ở giữa thanh tab | không có route | `AddTx.dc.html`, `M-AddTx.dc.html` |
| Kế hoạch | Có | Có | `/planning` | `Planning.dc.html`, `M-Planning.dc.html` |
| Quỹ đầu tư | Có | Có | `/funds` | `Funds.dc.html`, `M-Funds.dc.html` |
| Cài đặt | Có | Có | `/settings` | `Settings.dc.html`, `M-Settings.dc.html` |

- `/assets` chỉ chuyển hướng sang `/dashboard`.
- Địa chỉ một mục tiêu: `/dashboard?goal=…`.
- Cuối sidebar: avatar, tên, email, nút thu gọn menu (`components/navigation/Sidebar.tsx`).
- Badge đáo hạn: đếm sổ có kỳ hạn cần quyết định, sổ tích lũy tính 1 lần. Lấy từ sự kiện của dashboard, hoặc gọi `GET /api/v1/dashboard/overview`. Lỗi thì ẩn (`useMaturingDepositsCount.ts`).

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
- Mất mạng: thanh dưới "Bạn đang ngoại tuyến — đang xem dữ liệu đã lưu". Có mạng lại: "Đã có mạng trở lại" trong 3 giây. Artboard: `publicM-OfflineBanner.dc.html`.
- iPad (app Home Screen): có dải `.ios-edge-band` để tránh hiệu ứng mờ che tiêu đề.

## 6. Giao diện (`app/globals.css`)
Breakpoint chính: `md` (768px) tách mobile và desktop. Cài đặt chia 2 cột từ `lg`. Font: Be Vietnam Pro.

| Token | Sáng | Dùng cho |
| --- | --- | --- |
| `--c-canvas` | `#faf8f4` | Nền trang |
| `--c-card` / `--c-card-2` | `#ffffff` / `#f5f2ec` | Thẻ / nền phụ |
| `--c-line` / `--c-line-strong` | `#e9e5dc` / `#d8d3c5` | Viền |
| `--c-ink` / `--c-muted` | `#18181b` / `#68625d` | Chữ chính / phụ |
| `--c-navy` | `#0F2A4A` | Thương hiệu, nút chính |
| `--c-pos` / `--c-neg` / `--c-warn` | `#047857` / `#b91c1c` / `#b45309` | Lãi / lỗ / cảnh báo |
| Loại tài sản | quỹ `#2563eb`, tiết kiệm `#047857`, chi cố định `#b45309`, bảo hiểm `#7c3aed`, khác `#475569` | |
| Bo góc | thẻ 16px, điều khiển 10px | |

Chế độ tối: class `.dark` trên `<html>`. Lựa chọn lưu ở `localStorage.theme`; không lưu nghĩa là theo hệ thống. Prototype chỉ vẽ chế độ sáng.

## 7. Quy tắc chung
- Múi giờ nghiệp vụ duy nhất: `Asia/Ho_Chi_Minh`. Dùng `lib/dates`.
- Ngôn ngữ lưu ở cookie `locale` (1 năm). Giá trị lạ thì về `vi`.
- Tỉ lệ lạm phát mặc định 4%/năm (`lib/inflation.ts`). Ngưỡng gửi lại sổ mặc định 8%/năm (`lib/renewThreshold.ts`).
- Giá tự đồng bộ: vàng `0 2 * * *` UTC (09:00 VN), NAV `0 11 * * *` UTC (18:00 VN). Cron xác thực bằng `CRON_SECRET`.
- Giới hạn tần suất: làm mới NAV 5 lần/phút, giá vàng 10 lần/phút, có thêm giới hạn cho xuất PDF. Không kiểm tra được giới hạn thì từ chối (503).

## 8. Mô hình dữ liệu (tóm tắt từ migrations)
| Nhóm | Bảng |
| --- | --- |
| Mục tiêu, giao dịch | `savings_goals`, `investment_transactions` (loại `fund/bank/stock/gold`), view `active_investment_transactions`, view kiểm toán rút `withdrawal_ledger_audit`, `withdrawal_ledger_replay` |
| Quỹ, giá | `funds` (NAV, tự đồng bộ), `gold_price_settings`, `banks` |
| Kế hoạch tháng | `monthly_plans` (lương), `fixed_expenses`, `fixed_expense_overrides`, `plan_other_expenses`, `recurring_savings`, `recurring_saving_overrides`, `recurring_saving_fulfillments`, `plan_dca_skips`, `fund_investments`, `direct_savings` |
| Bảo hiểm | `insurance_members`, `insurance_savings`, `plan_excluded_insurance_members`, `plan_insurance_member_overrides` |
| Nợ, cho vay | `debts`, `debt_payments`, `loans_given`, `loan_receipts` |
| Thử thách tiết kiệm | `savings_challenges`, `savings_challenge_days` |
| Khác | `user_settings`, `net_worth_snapshots`, `*_rate_limit`, `health_check` |

Bảng trong danh sách có thể đã đổi cột ở migration sau. Một số bảng cũ (`fund_investments`, `direct_savings`) có thể không còn dùng — xem "Chưa chắc".

## Chưa chắc / cần xác nhận
- `fund_investments`, `direct_savings` còn dùng hay đã bỏ sau `20260321000001_unify_investments.sql`?
- Cấu hình Supabase production (độ dài mật khẩu, bật xác nhận email) không nằm trong repo. `supabase/config.toml` chỉ áp dụng cho local.

## Phát hiện khi đọc code
1. Thanh offline là `fixed bottom-0 z-50`, thanh tab mobile là `z-40` (`OfflineBanner.tsx`, `MobileBottomTabs.tsx`). Khi mất mạng, thanh này che phần dưới thanh tab trên mobile. Chưa thử trên máy thật.
2. `Header`, `UserMenu`, `ThemeToggleButton`, `Breadcrumb` không bao giờ hiện: cả 4 trang trong `(app)` đều nằm trong `PAGES_WITH_OWN_HEADER` (`AuthenticatedLayout.tsx`). Đây là code thừa. `UserMenu` còn đăng xuất kiểu `global`, khác Cài đặt (`local`).
3. Nút + mobile có `aria-label="Add transaction"` viết cứng tiếng Anh. Nút đóng hộp thoại Cài đặt cũng là "Close". Ảnh hưởng người dùng trình đọc màn hình tiếng Việt.
