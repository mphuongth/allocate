# Cairn: đặc tả (spec) viết lại từ code

Prototype chạy được (code UI, API và database schema thật của app, chạy ngay trong trình duyệt; dữ liệu mất khi đóng tab): https://claude.ai/artifact/NsyUAxvX9gjr9JF65mZoVo

Spec mô tả app **hoạt động thế nào**, đọc từ code. Đây không phải yêu cầu sản phẩm đã được duyệt.

| File | Nội dung |
| --- | --- |
| [01](01-tong-quan-he-thong.md) | Kiến trúc, điều hướng, design token, dữ liệu |
| [02](02-auth-landing-cai-dat.md) | Trang công khai, đăng nhập, cài đặt |
| [03](03-tong-quan-muc-tieu.md) | Tổng quan và mục tiêu |
| [04](04-bao-hiem-no-thu-thach-bao-cao.md) | Bảo hiểm, nợ, cho vay, thử thách tiết kiệm, báo cáo, tiền thưởng và quyết toán thuế |
| [05](05-giao-dich-dao-han.md) | Giao dịch và đáo hạn |
| [06](06-ke-hoach-thang.md) | Kế hoạch tháng |
| [07](07-quy-dau-tu-gia.md) | Quỹ đầu tư và giá |

## Giới hạn của bản này

- Spec mô tả code trên `main` sau khi merge PR #966 (commit `67074c7`).
- Spec không tự cập nhật khi code đổi. Bản này được đối chiếu bằng cách đọc code, chưa kiểm lại từng dòng trên app.
- Prototype dùng cùng code đó (tới PR #962, chưa có các sửa của #963 đến #966).
- Bộ E2E đầy đủ (239 test) chỉ mới chạy trên code của PR #956. Code sau đó (PR #958 đến #966) đã qua unit test, test database và nhóm E2E smoke trên CI, chưa chạy lại bộ đầy đủ.
- Trong prototype: giá quỹ và giá vàng là số mẫu, email được giả lập trên trang, không tải được file (báo cáo PDF, file mẫu nhập liệu).
- Một số trạng thái chưa chụp được (ví dụ: đang tải của phần lớn nút, đáo hạn sổ tích luỹ, file PDF báo cáo).
- Các lỗi trong spec được tìm bằng cách đọc code. 4 lỗi ở mục dưới đã tái hiện trên app và đã sửa; các lỗi khác chưa tái hiện, trừ khi spec ghi rõ.

## Lỗi đã báo và đã sửa trên `main`

1. #942: chuyển sổ đáo hạn vào nhiều quỹ khi tổng bị lệch. Sửa ở #946.
2. #943: ghi chú sổ ngân hàng bị tên ngân hàng ghi đè. Sửa ở #947.
3. #944: không xoá được "Khoản khác" trong kế hoạch tháng. Sửa ở #948.
4. #945: thanh báo offline đè lên thanh tab trên mobile. Sửa ở #949.
