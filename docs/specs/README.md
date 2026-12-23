# Cairn: đặc tả (spec) viết lại từ code

Prototype chạy được (code UI, API và database schema thật của app, chạy ngay trong trình duyệt; dữ liệu mất khi đóng tab): https://claude.ai/artifact/NsyUAxvX9gjr9JF65mZoVo

Spec mô tả app **đang chạy thế nào**, đọc từ code. Đây không phải yêu cầu sản phẩm đã được duyệt.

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

- Prototype chụp code ngày 2026-12-23, không tự cập nhật khi code đổi. Bộ E2E của repo chạy trên nó: 237/238 pass; test còn lại dùng cookie phiên hỏng, thứ prototype không có.
- Trong prototype: giá quỹ và giá vàng là số mẫu, email được giả lập trên trang, không tải được file (báo cáo PDF, file mẫu nhập liệu).
- Một số trạng thái chưa chụp được (ví dụ: đang tải của phần lớn nút, đáo hạn sổ tích luỹ, file PDF báo cáo).
- Các lỗi trong spec được tìm bằng cách đọc code. 4 lỗi ở mục dưới đã tái hiện trên app local ngày 2026-12-23; các lỗi khác chưa.

## Lỗi nên kiểm tra trước (đã đối chiếu lại trong code)

1. Chuyển sổ đáo hạn vào nhiều quỹ: tổng từng quỹ lệch "Tiền thực nhận" vẫn gửi được (`MaturityResolveSheet.tsx:349`).
2. Ghi chú nhập cho sổ ngân hàng bị tên ngân hàng ghi đè (`addTransactionModel.ts:305,359`).
3. "Khoản khác" trong kế hoạch tháng không xoá được từ giao diện (`planActions.ts` chỉ có thêm và sửa).
4. Thanh báo offline đè lên thanh tab trên mobile (`OfflineBanner.tsx:57`).
