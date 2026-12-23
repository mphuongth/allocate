# Cairn: đặc tả (spec) viết lại từ code

Prototype (235 màn hình): https://claude.ai/artifact/3Jsdoya4xeNN8CJzbY2y14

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

- Prototype chỉ có giao diện sáng và tiếng Việt. Số liệu là giả, một số con số chưa khớp công thức.
- Prototype bấm được để chuyển màn hình. Form không lưu dữ liệu.
- Một số màn hình chưa có bản mobile. File PDF báo cáo chưa được vẽ.
- Các lỗi trong spec được tìm bằng cách đọc code. Phần lớn chưa tái hiện trên app.

## Lỗi nên kiểm tra trước (đã đối chiếu lại trong code)

1. Chuyển sổ đáo hạn vào nhiều quỹ: tổng từng quỹ lệch "Tiền thực nhận" vẫn gửi được (`MaturityResolveSheet.tsx:349`).
2. Ghi chú nhập cho sổ ngân hàng bị tên ngân hàng ghi đè (`addTransactionModel.ts:305,359`).
3. "Khoản khác" trong kế hoạch tháng không xoá được từ giao diện (`planActions.ts` chỉ có thêm và sửa).
4. Thanh báo offline đè lên thanh tab trên mobile (`OfflineBanner.tsx:57`).
