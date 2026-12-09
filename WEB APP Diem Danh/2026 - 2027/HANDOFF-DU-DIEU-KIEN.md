# Tiếp tục công việc Đủ điều kiện — 09/12/2026

## Yêu cầu và phạm vi

- Chỉ thử sửa xem trước/in cho Đủ điều kiện, mẫu `00-Mau/07 - Du Dieu Kien.xlsx`. Chưa áp dụng các mẫu khác.
- Mỗi mẫu, thậm chí mỗi tab, có khổ giấy/lề riêng. Không lấy mẫu Thống kê áp dụng cho mẫu khác.
- Người dùng báo In danh sách đúng nhưng XEM TRƯỚC BẢN IN sai, mất nội dung hoặc không rõ trang 2.
- Hình so sánh: `C:/Users/OneBee/Desktop/H1.png` (sai), `C:/Users/OneBee/AppData/Local/Temp/codex-clipboard-3e33e023-49c0-4e4b-bacf-7b2c18b9b425.png` (bản in chuẩn để đối chiếu). H1 có phần tên người ký/Nơi nhận tràn qua khoảng cách giữa trang, trang 2 nhìn hẹp hơn.

## Đã sửa tại máy, CHƯA triển khai Web App

### Code/ExamEligibility.gs

- KT1/KT2: ngày ký ghi F63:I63, không E63; có dịch hàng theo số học sinh (`shift=count-50`). Xóa E ở hàng ngày ký, gộp F:I, normal + italic.
- KT2 khi `examAttempt !== '2'`: để trống tên giám thị 1 (A69:B69), giám thị 2 (C69:E69), giáo viên (F69:I69), ngày ký F63:I63, giá trị ngày thi E7:G7 và phòng H7:I7. Giữ nhãn Ngày thi/Phòng. Khi lần 2 mới điền các thông tin đó.
- Thêm `eligibilityPrintLayout_(kind)` theo thông số đọc XML mẫu 07: tất cả A4 dọc; DDK trên 15/dưới 20/trái 20/phải 10 mm; KDDK 15/20/15/5 mm; KT1/KT2 15/10/15/5 mm.
- HTML export trả thêm `printLayout`.
- Lưu ý PDF export vẫn có URL dùng lề hardcode cũ, chưa đồng bộ theo tab. Cần đối chiếu nếu tiếp tục xử lý PDF.

### Code/Index.html

- Code Đủ điều kiện nằm trong thuộc tính iframe `srcdoc`, đã HTML-escape. Cần decode/encode đúng khi sửa, không chạm iframe Bảng điểm khác.
- `save()` của Đủ điều kiện: nếu lần 2, gọi confirm đúng câu `Bạn xác nhận lưu thông tin cho điều kiện thi kết thúc lần 2.`; Hủy thì dừng. Áp dụng cả luồng tự gọi save trước in/xuất.
- Thêm `paginateEligibility(doc,layout)` và gọi trong onload của `setupGradePreviewZoom` sau `doc.fonts.ready`.
- Đọc chiều cao tất cả hàng trước khi di chuyển hàng; nhóm các hàng có rowspan; chia theo vùng giấy; giữ chiều cao hàng; nhiều section `.eligibility-paper`.
- Sửa mới nhất: mỗi section `position:relative;overflow:hidden;flex-shrink:0`; div chứa bảng `position:absolute` ở lề trái/trên rồi transform scale. Mục đích ngăn chiều cao bố cục chưa scale tràn qua tờ kế tiếp như H1.
- `printHtml` được cập nhật sau paginate, trước khi thêm wrapper zoom. Cần kiểm tra thực tế luồng In danh sách và thời điểm onload, vì preview() trả trước onload.
- Khung zoom vẫn dùng `gpZoomPage`, `gpZoomCanvas`, `gpZoomHolder` và thao tác kéo/cuộn/zoom có sẵn.

### Mẫu Excel 07

- Đã sửa style ô neo F63 của KT1 và KT2 thành normal, italic. F63:I63 vốn đã gộp trong mẫu.
- Đã chỉnh ZIP/XML trực tiếp để giữ các phần khác và thay đổi có sẵn của người dùng; kiểm tra parse XML toàn bộ thành công. Chưa render hoặc mở Excel để kiểm tra trực quan. Cần kiểm tra lại nếu tiếp tục sửa mẫu.

## Kiểm tra đã chạy

- Node vm.Script kiểm tra cú pháp ExamEligibility.gs; kiểm tra điều kiện lần thi.
- Test Playwright Edge headless với bảng giả 100 hàng: 4 trang; đủ 100 hàng, có học sinh cuối; nội dung trong trang; các trang cùng rộng/thẳng trái, cách nhau 20px.
- Test tạm: `C:/Users/OneBee/AppData/Local/Temp/eligibility-preview-check.mjs`.
- Playwright có ở `C:/Users/OneBee/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs`, launch channel `msedge`.
- CHƯA kiểm chứng trực tiếp Web App, dữ liệu thật 25 học sinh của hình H1, hoặc so sánh PDF/bản in pixel.

## Việc tiếp theo

1. Đối chiếu xem trước sau sửa với bản In danh sách của chính dữ liệu H1; kiểm tra đủ trang 2, lề/kích thước trang, chữ ký và Nơi nhận.
2. Kiểm tra rowspans/nhóm quá chiều cao trang: hiện có fallback tăng chiều cao section nếu nhóm cao quá trang, không còn đúng A4 trong trường hợp này; cần xử lý nếu xuất hiện.
3. Xác minh không ảnh hưởng bản In danh sách đang đúng; kiểm tra race giữa preview onload và popup print.
4. Chỉ triển khai khi có phạm vi/ủy quyền phù hợp từ người dùng; chưa có thao tác triển khai nào trong phiên này.

## Cẩn trọng với working tree

Trước khi bắt đầu đã có nhiều file thay đổi của người dùng: mẫu 07, Code/Code.gs, Config.gs, ExamEligibility.gs, Grades.gs, Java.html, Statistics.gs, StatisticsPrint.gs. Không reset/ghi đè các thay đổi này. Phiên này sửa thêm mẫu 07, ExamEligibility.gs, Index.html. Không có commit.
