# Cairn: đặc tả (spec) viết lại từ code

Prototype chạy được (code UI, API và database schema thật của app, chạy ngay trong trình duyệt; dữ liệu mất khi đóng tab): https://claude.ai/artifact/NsyUAxvX9gjr9JF65mZoVo

Spec mô tả app **hoạt động thế nào**, đọc từ code. Đây không phải yêu cầu sản phẩm đã được duyệt.

| File | Nội dung |
| --- | --- |
| [01](01-tong-quan-he-thong.md) | Kiến trúc, điều hướng, design token, dữ liệu |
| [02](02-auth-landing-cai-dat.md) | Trang công khai, đăng nhập, cài đặt |
| [03](03-tong-quan-muc-tieu.md) | Tổng quan và mục tiêu |
| [04](04-bao-hiem-no-thu-thach-bao-cao.md) | Bảo hiểm, nợ, cho vay, thử thách tiết kiệm, báo cáo |
| [05](05-giao-dich-dao-han.md) | Giao dịch và đáo hạn |
| [06](06-ke-hoach-thang.md) | Kế hoạch tháng |
| [07](07-quy-dau-tu-gia.md) | Quỹ đầu tư và giá |

## Giới hạn của bản này

- Spec mô tả code của PR #954, đã có trên `main` (commit `e891f44`).
- Spec không tự cập nhật khi code đổi. Bản này được đối chiếu bằng cách đọc code, chưa kiểm lại từng dòng trên app.
- Prototype dùng cùng code đó, trừ bốn sửa lỗi nhỏ làm sau lần đăng gần nhất: màu số lỗ trong báo cáo PDF; số CCQ tự tính khi dán từ Excel; bật DCA mà không lưu được tháng bắt đầu thì báo lỗi và tắt lại DCA; lưu điều chỉnh phân bổ lỗi thì không tạo trùng khoản khác.
- Bộ E2E đầy đủ (239 test) đã đạt trên bản cuối của PR #954.
- Trong prototype: giá quỹ và giá vàng là số mẫu, email được giả lập trên trang, không tải được file (báo cáo PDF, file mẫu nhập liệu).
- Một số trạng thái chưa chụp được (ví dụ: đang tải của phần lớn nút, đáo hạn sổ tích luỹ, file PDF báo cáo).
- Các lỗi trong spec được tìm bằng cách đọc code. 4 lỗi ở mục dưới đã tái hiện trên app và đã sửa; các lỗi khác chưa tái hiện, trừ khi spec ghi rõ.

## Lỗi đã báo và đã sửa trên `main`

1. #942: chuyển sổ đáo hạn vào nhiều quỹ khi tổng bị lệch. Sửa ở #946.
2. #943: ghi chú sổ ngân hàng bị tên ngân hàng ghi đè. Sửa ở #947.
3. #944: không xoá được "Khoản khác" trong kế hoạch tháng. Sửa ở #948.
4. #945: thanh báo offline đè lên thanh tab trên mobile. Sửa ở #949.
