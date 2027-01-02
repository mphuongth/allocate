# 02. Trang công khai, đăng nhập và cài đặt

## A. Landing `/` (`app/page.tsx`)
Artboard: `Landing.dc.html`, `publicM-Landing.dc.html`.
- Vào được khi chưa đăng nhập. Đã đăng nhập thì chuyển `/dashboard`. Auth lỗi thì vẫn hiện trang.
- Bố cục: thanh nav dính (liên kết Xem trước, Tính năng, Cách hoạt động, Kế hoạch tháng; nút VI/EN; Đăng nhập; Bắt đầu ngay) → hero + mockup → tour 4 màn hình (tab, ảnh thật trong `public/tour`, mobile đổi ảnh dưới 640px; ảnh chụp từ tài khoản mẫu) → 6 tính năng → 3 bước → giới thiệu kế hoạch tháng → CTA → footer (chính sách, điều khoản).
- Hero: nút "Bắt đầu miễn phí" (tới `/auth/signup`) và liên kết "Tìm hiểu thêm". Nút "Thử với dữ liệu mẫu" chỉ hiện khi có biến `NEXT_PUBLIC_DEMO_URL`, và mở địa chỉ đó. CTA cuối trang cũng có nút này.
- Cam kết ở hero: "Cairn chỉ giúp bạn ghi nhận và lập kế hoạch tài chính. Không giữ tiền, không thực hiện giao dịch thay bạn." Mockup dùng đúng số của tài khoản mẫu (`features/landing/landingSample.ts`) và ghi "Số liệu mẫu tính đến 27/12/2026".
- Phần quỹ nói Cairn lấy giá mới khi bật tự động cập nhật, không hứa giá mới mỗi ngày. Bản thử (`NEXT_PUBLIC_SAMPLE_PRICES`) có câu riêng: đang dùng giá mẫu.
- Trang luôn ở chế độ sáng, dù app đang chọn chế độ tối.
- Màn ≤760px: các liên kết nav nằm thành một hàng riêng dưới logo, cuộn ngang được.
- Mobile (≤640px): mockup điện thoại thay mockup desktop, 1 cột. Tab của tour là một hàng cuộn ngang, tab đang chọn tự cuộn vào tầm nhìn.
- Trong prototype, mockup và ảnh tour chỉ là hình thay thế.

## B. Chính sách `/privacy`, điều khoản `/terms` (`app/LegalPage.tsx`)
Artboard: `publicPrivacy.dc.html`, `publicTerms.dc.html`. Công khai, rộng tối đa 720px, có nút đổi ngôn ngữ và liên kết sang trang còn lại. Privacy có 5 mục, Terms có 4 mục.

## C. Đăng nhập và tài khoản (`app/auth/*`)
Layout chung (`AuthLayout.tsx`): desktop là thẻ rộng 380px ở giữa, logo phía trên. Mobile là toàn màn hình, không thẻ, dòng đổi trang nằm ở đáy.

### C1. Đăng nhập `/auth/login`
Artboard: `Login.dc.html`, `publicM-Login.dc.html`, `publicLoginError.dc.html`, `publicLoginExpired.dc.html`.
- Trường: Email, Mật khẩu (có nút hiện/ẩn). Liên kết "Quên mật khẩu?", "Đăng ký".
- `supabase.auth.signInWithPassword`. Sai: "Email hoặc mật khẩu không đúng." Lỗi mạng: "Không thể kết nối…".
- Nút có trạng thái "Đang đăng nhập…" rồi "Đang chuyển trang…". Thành công thì tải lại cả trang tới `next` (đã lọc) hoặc `/dashboard`.
- `?expired=true` hiện "Phiên làm việc đã hết hạn".

### C2. Đăng ký `/auth/signup`
Artboard: `publicSignup.dc.html`, `publicM-Signup.dc.html`, `publicSignupErrors.dc.html`, `publicSignupSent.dc.html`.
| Trường | Luật | Thông báo |
| --- | --- | --- |
| Họ và tên | bắt buộc | "Nhập họ và tên của bạn." |
| Email | bắt buộc, đúng dạng | "Nhập email của bạn." / "Email này chưa đúng…" |
| Mật khẩu | bắt buộc, ≥ 8 (kiểm tra cả khi rời ô) | "Mật khẩu phải có ít nhất 8 ký tự." |
- Lỗi đầu tiên được focus. Lỗi từ server luôn hiện cùng một câu "Không thể tạo tài khoản" để không lộ email đã đăng ký.
- Nếu Supabase không trả phiên: màn "Kiểm tra email". Ngược lại vào `/dashboard`.
- Tên lưu ở `user_metadata.full_name`. Cuối trang có liên kết chính sách và điều khoản (mở tab mới).

### C3. Quên mật khẩu `/auth/forgot-password`
Artboard: `publicForgot.dc.html`, `publicForgotDeadLink.dc.html`, `publicForgotSent.dc.html`.
- Luôn báo "đã gửi" dù email có tài khoản hay không. Chỉ hiện lỗi quá nhiều yêu cầu hoặc mất kết nối.
- Gửi lại cùng email trong 60 giây: không gọi API, giữ màn đã gửi.
- `?error=link`: báo link hết hạn, đã dùng, hoặc mở ở trình duyệt khác.

### C4. Callback và đặt mật khẩu mới
Artboard: `publicReset.dc.html`, `publicResetError.dc.html`, `publicComplete.dc.html`, `publicAuthError.dc.html`.
- `/auth/callback` đổi `code` lấy phiên. Loại khôi phục mật khẩu: đặt cookie `cairn-recovery` (30 phút) rồi tới `/auth/reset-password`. Loại khác: `/auth/complete` (xóa cache rồi vào `/dashboard`). Lỗi: flow khôi phục về màn link hỏng, còn lại `/auth/auth-code-error`.
- `/auth/reset-password` chỉ mở khi cookie khớp người đang đăng nhập. Mật khẩu ≥ 8. Nếu tab khác đã đổi tài khoản thì từ chối. Lỗi có thể: trùng mật khẩu cũ, quá dễ đoán, quá nhiều lần, mất kết nối.

### C5. Offline `/~offline`
Artboard: `publicOffline.dc.html`. Chữ tiếng Anh viết cứng. Nút "Go back" tới `/dashboard`.

### C6. Tài khoản dùng thử (`components/layout/DemoBanner.tsx`)
- Thanh này hiện trong app khi email đang đăng nhập trùng biến `NEXT_PUBLIC_DEMO_EMAIL`. Không đặt biến thì không hiện.
- Mobile: lần đầu hiện đầy đủ, có nút "Thu gọn". Khi sang trang khác hoặc ở lần mở sau thì chỉ còn một dòng "Dữ liệu mẫu" và nút "Xem thêm". Không tắt hẳn được. Đã xem hay chưa lưu ở `localStorage` (`cairn-demo-seen`). Desktop luôn hiện đầy đủ.
- Câu chữ: "Bạn đang dùng dữ liệu mẫu. Hãy khám phá Cairn mà không cần nhập thông tin tài chính thật."
- Mobile dùng câu ngắn: "Dữ liệu mẫu, không cần nhập thông tin thật.", "Tạo tài khoản", "Trang giới thiệu".
- "Tạo tài khoản của tôi" tới `/auth/signup`; "Quay lại trang giới thiệu" tới `/`. Cả hai đăng xuất trình duyệt này (`scope: local`) và xóa cache trước khi chuyển. Lỗi: toast "Đăng xuất thất bại", ở lại trang.

## D. Cài đặt `/settings`
Artboard: `Settings.dc.html`, `M-Settings.dc.html`, `publicSettingsLoading.dc.html`.
Code: `app/(app)/settings/` (`useSettingsController.ts` dùng chung cho 2 bản).
- Tên, email và cách đăng nhập đọc từ token của phiên (`lib/sessionUser.ts`), trang không chờ Supabase Auth.
- Desktop: tiêu đề "Tùy chọn", 2 cột. Trái: Hồ sơ, Tùy chỉnh, Lạm phát, Sổ tiết kiệm, Đăng xuất, phiên bản. Phải: Đồng bộ giá, Dữ liệu, Tài khoản.
- Mobile: một cột. Ngôn ngữ và Giao diện là sheet chọn rồi bấm "Áp dụng". Desktop bấm là áp dụng ngay.

| Chức năng | Hành vi | API | Artboard |
| --- | --- | --- | --- |
| Sửa hồ sơ | Chỉ sửa tên; email chỉ đọc. Lưu xong hiện "Đã lưu" 1,4 giây rồi đóng. Lỗi: toast, form giữ nguyên. Bấm nền không đóng. | `auth.updateUser` + `refreshSession` | `publicSettingsProfile`, `publicSettingsSaved`, `publicM-SettingsProfile` |
| Ngôn ngữ | Ghi cookie rồi refresh | — | `publicM-SettingsLanguage` |
| Giao diện | Sáng / Tối / Hệ thống | — | `publicM-SettingsAppearance` |
| Tỉ lệ lạm phát | Ô trống = mặc định 4; nhập 0 = không lạm phát; nhận dấu phẩy; 0–100. Nút Lưu tắt khi sai. | `GET/PUT /api/v1/user-settings` | trong trang |
| Ngưỡng gửi lại | Như trên, mặc định 8 | như trên | trong trang |
| Đồng bộ giá | Gọi song song NAV và vàng. Trạng thái: đang tải / đã cập nhật / một phần / quá nhiều / thất bại, giữ 3 giây. Không chạy được NAV nào và vàng lỗi = thất bại. Thành công thì xóa cache tổng quan và quỹ. Bản thử ghi "✓ Đã nạp giá mẫu (mô phỏng)". | `POST /api/v1/funds/refresh-nav`, `POST /api/v1/gold-price/refresh`, `GET /api/v1/prices/last-sync` | `publicSettingsSync` |
| Nguồn giá vàng | Bảng giá công khai của DOJI, lấy giá mua vào của nhẫn tròn trơn 9999 (`lib/scrape-gold.ts`) | — | — |
| Xuất dữ liệu | Mở sheet tải báo cáo PDF (xem spec 04) | `GET /api/v1/dashboard/overview`, `POST /api/v1/report` | — |
| Đổi mật khẩu | Chỉ hiện với tài khoản email. Kiểm tra mật khẩu cũ bằng một client tạm, mật khẩu mới ≥ 8. | Supabase Auth | `publicSettingsPassword`, `publicSettingsPasswordError`, `publicM-SettingsPassword` |
| Xóa tài khoản | Hộp thoại kể tên các dữ liệu sẽ mất, gồm cả khoản thưởng. Phải gõ đúng email (không phân biệt hoa thường). Server dùng `getUser()`, xóa auth user; dữ liệu xóa theo khóa ngoại. Thành công về `/`. Mất mạng: báo "Mất kết nối nên chưa rõ tài khoản đã xóa hay chưa.". | `DELETE /api/v1/account` (204 / 400 / 401 / 500) | `publicSettingsDelete`, `publicM-SettingsDelete` |
| Đăng xuất | Chỉ trình duyệt này (`scope: local`), xóa cache, về login. Lỗi: toast, không xóa. | Supabase Auth | trong trang |

## E. Khi Supabase Auth chậm hoặc không trả lời
Code: `lib/authOutage.ts`, `proxy.ts`, `lib/supabase-server.ts`.
- Server chờ tối đa 15 giây khi hỏi "người dùng là ai" hoặc làm mới phiên. Quá hạn thì tính là lỗi dịch vụ, không tính là đã đăng xuất.
- API: trả 500, màn hình báo lỗi tải và cho thử lại. Tổng quan tự thử lại một lần trước khi báo.
- Mở trang trong app khi phiên đã hết hạn mà không làm mới được: trang "Chưa kết nối được" (503) với nút "Thử lại", không chuyển về đăng nhập.
- `/auth/login`, `/auth/signup`: vẫn hiện form.
- Chưa có giới hạn này: `/auth/callback` (đổi `code` lấy phiên) và nút Đăng xuất.

## Chưa chắc / cần xác nhận
- Supabase production có bắt xác nhận email không? Local là không (`enable_confirmations = false`), nên màn "Kiểm tra email" không xuất hiện ở local.

## Phát hiện khi đọc code
1. Trang `/~offline` chỉ có tiếng Anh, trong khi app mặc định tiếng Việt (`app/~offline/page.tsx`).
2. Mật khẩu tối thiểu 8 chỉ kiểm tra ở giao diện. `supabase/config.toml` đặt `minimum_password_length = 6`, nên gọi thẳng API Auth ở local có thể đặt 6 ký tự. Cần kiểm tra cấu hình production.
3. Số phiên bản "Cairn v0.4" viết cứng ở 2 view Cài đặt; `package.json` là `0.1.0`.
4. Footer landing "© 2026" viết cứng trong `messages`, sẽ cũ từ năm 2027.
