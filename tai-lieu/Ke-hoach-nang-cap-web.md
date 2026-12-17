# Kế hoạch nâng cấp web Đất lửa Quảng Trị: chatbot AI, bài kiểm tra, bản đồ

17/12/2026 · Mai

> Bản xuất từ Claude Doc: https://claude.ai/artifact/DPD7zw2Xr9cmCFqGNC3XJh

## Tóm tắt

Kế hoạch gồm 4 giai đoạn trong 6 tuần, từ 21/12/2026 đến 31/01/2027, xong trước Tết Đinh Mùi. Làm theo thứ tự: tối ưu bản đồ trước (1 tuần), rồi chatbot hỏi đáp (2 tuần), rồi bài kiểm tra tự chấm (2 tuần), cuối cùng thử với học sinh và cập nhật báo cáo KHKT (1 tuần).

- **Bản đồ trước**, vì đề tài là “ứng dụng bản đồ số” và trang hiện nặng 1,6 MB chỉ riêng file HTML. Chatbot và bài kiểm tra sẽ thêm mã, nên phải dọn nền trước.
- **Chatbot** trả lời chỉ dựa trên nội dung trang và báo cáo của nhóm, kèm chỉ dẫn “đọc thêm ở mục nào”, để học sinh tự tra chứ không chép đáp án.
- **Bài kiểm tra** dùng ngân hàng câu hỏi trắc nghiệm do giáo viên duyệt (chấm ngay trên trình duyệt, không tốn phí AI) và câu tự luận do AI chấm theo thang 0–8 mà báo cáo đã đề xuất.
- **Khóa API không bao giờ nằm trong mã trang.** Một máy chủ trung gian nhỏ (Cloudflare Worker, miễn phí đến 100.000 lượt/ngày) giữ khóa và gọi AI thay cho trình duyệt.

Mình hiểu “sơ đồ” là phần **bản đồ di tích** (8 bản đồ Leaflet). Nếu Mai muốn nói phần Niên biểu hay sơ đồ khác, chỉ cần ghi chú lại.

## Vấn đề của phần bản đồ

Nguyên nhân chính khiến bản đồ chạy chậm là trang tải quá nhiều thứ cùng lúc: 1,4 MB ảnh nhúng thẳng vào HTML, 216 KB ranh giới tỉnh chưa rút gọn, và 8 bản đồ riêng biệt trên một trang. Kết quả dưới đây đọc từ mã nguồn công khai ([repo nguyenlam-011/dat-lua-quang-tri](https://github.com/nguyenlam-011/dat-lua-quang-tri), bản ngày 16/12/2026).

| # | Vấn đề | Bằng chứng trong mã | Cách sửa |
| --- | --- | --- | --- |
| 1 | Ảnh nhúng base64 trong HTML | 11 ảnh `data:image/jpeg;base64` làm index.html nặng 1,58 MB; trong khi các ảnh này đã có sẵn ở `assets/images/` | Trỏ `<img>` về file trong `assets/images/`, chuyển sang WebP, thêm `loading="lazy"`, `width`/`height`. HTML dự kiến còn dưới 100 KB |
| 2 | Ranh giới tỉnh quá chi tiết | Biến `QUANG_TRI_BOUNDARY` dài 216 KB, 5.458 điểm, tọa độ 14–15 chữ số thập phân | Rút gọn bằng mapshaper (giữ 5 chữ số, khoảng 500 điểm), tách ra file `.geojson` riêng, chỉ tải khi cuộn tới bản đồ tổng quan. Dự kiến 15–25 KB |
| 3 | 8 bản đồ Leaflet trên một trang | 7 bản đồ nhỏ ở từng di tích + 1 bản đồ tổng quan, mỗi cái tải ô bản đồ riêng | Giữ 1 bản đồ tổng quan. Ở từng di tích thay bằng nút “Xem trên bản đồ” để bay tới ghim, hoặc ảnh tĩnh, bấm mới tải bản đồ |
| 4 | Toàn bộ chức năng trang chờ Leaflet | Mã trang để trong `<script type="text/plain">`, chỉ chạy sau khi tải xong Leaflet từ unpkg rồi jsdelivr. CDN chậm thì mục lục, tìm kiếm, câu hỏi ôn tập cũng đứng | Tách mã trang và mã bản đồ. Mã trang chạy ngay với `defer`; chỉ phần bản đồ chờ Leaflet |
| 5 | CSS Leaflet tải hai lần | Hai thẻ `leaflet.css` từ unpkg và jsdelivr, cả hai chặn hiển thị | Giữ một thẻ, hoặc tự lưu Leaflet trong repo |
| 6 | Vá kích thước bằng hẹn giờ | Mỗi bản đồ gọi `invalidateSize` 4 lần (0, 100, 400, 1000 ms); `bootMaps` còn hỏi `window.L` mỗi 100 ms | Dùng `ResizeObserver` một lần, bỏ vòng chờ thừa |
| 7 | Máy chủ chỉ đường dùng thử | Gọi `router.project-osrm.org`, máy chủ demo không dành cho sử dụng thật, có thể bị giới hạn khi cả lớp cùng bấm | Mặc định mở Google Maps (đã có sẵn); giữ vẽ lộ trình là tùy chọn |
| 8 | Mã cũ trong repo lệch với trang | `main.js` và `style.css` không được trang dùng, và `main.js` còn đếm “11 di tích” trong khi trang có 7 | Xóa hoặc đồng bộ lại để tránh sửa nhầm file |
| 9 | Báo cáo nói có cluster, mã thì không | Báo cáo KHKT ghi v0.9 “Marker chồng → Cluster”, nhưng trang hiện không dùng thư viện gom ghim | Thêm `Leaflet.markercluster`, hoặc sửa câu trong báo cáo cho khớp |

Sau giai đoạn này nên đo lại bằng PageSpeed Insights trên điện thoại để có số liệu trước/sau cho báo cáo.

## Phương án kỹ thuật

**Cập nhật 17/12/2026:** theo yêu cầu của Mai, phương án chuyển sang máy chủ Node.js (Express) + PostgreSQL đặt cùng thư mục mã nguồn trang. Máy chủ giữ khóa API thay cho Cloudflare Worker, và database lưu ngân hàng câu hỏi, lớp, bài làm, điểm, nhật ký chatbot. Bản đầu đã viết và chạy thử xong (nhánh `node-postgres`). Gợi ý đưa lên mạng: Render (Node.js, gói Free) + Neon (PostgreSQL, gói Free 1 GB, không hết hạn). Các mục dưới đây vẫn đúng về cách chatbot và bài kiểm tra hoạt động.

Trang vẫn là site tĩnh trên GitHub Pages; chỉ thêm một Cloudflare Worker làm trung gian giữ khóa API. Trình duyệt của học sinh gửi câu hỏi tới Worker, Worker thêm khóa và gọi Claude, rồi trả câu trả lời về. Khóa nằm trong mục Secrets của Worker, không xuất hiện trong mã trang hay trong repo.

### Chatbot hỏi đáp

- **Nguồn kiến thức:** nội dung trang (khoảng 30.000 ký tự) và báo cáo KHKT (khoảng 34.000 ký tự). Tổng khoảng 30.000 token, đủ nhỏ để đặt nguyên vào lời nhắc hệ thống, không cần cơ sở dữ liệu vector. Bật prompt caching để mỗi câu hỏi chỉ trả giá rẻ cho phần nguồn lặp lại.
- **Cách trả lời:** chỉ dựa trên nguồn đã duyệt; nếu nguồn không có thông tin thì nói rõ “tài liệu chưa đề cập” thay vì đoán. Mỗi câu trả lời kèm liên kết tới mục liên quan trên trang (ví dụ `#thanh-co`) để học sinh tự đọc và đối chiếu, đúng tiêu chí “chủ động tìm kiếm, đối chiếu nguồn” trong báo cáo.
- **Chế độ gợi mở:** với câu giống câu ôn tập, bot gợi ý hướng tìm thay vì đưa đáp án ngay.
- **Giao diện:** nút chat nổi góc màn hình, câu hỏi gợi ý theo từng di tích, nút “Hỏi về di tích này” trong mỗi phòng triển lãm.
- **Mô hình:** mặc định Claude Opus 5.5 (`claude-opus-5-5`) ở mức effort thấp. Claude Haiku 5.5 rẻ hơn nhiều, xem mục Chi phí để Mai chọn.

### Bài kiểm tra tự chấm

- **Ngân hàng câu hỏi:** dùng AI soạn nháp từ 70 câu ôn tập hiện có (7 di tích × 10 câu) thành khoảng 140 câu trắc nghiệm 4 lựa chọn, kèm giải thích và liên kết nguồn. Giáo viên duyệt từng câu trước khi đưa lên. Lưu thành file `quiz.json` trong repo.
- **Đề ngẫu nhiên:** mỗi lượt lấy 10 câu, trộn thứ tự đáp án; chọn theo di tích hoặc tổng hợp; có giới hạn thời gian tùy chọn.
- **Chấm trắc nghiệm ngay trên trình duyệt:** không cần AI, không tốn phí. Hiện điểm, câu sai, giải thích và liên kết “đọc lại mục này”.
- **Câu tự luận do AI chấm:** 1–2 câu mỗi đề, Worker gửi bài làm kèm đáp án mẫu và thang 4 tiêu chí × 0–2 điểm (tổng 0–8) đã có trong báo cáo. AI trả điểm từng tiêu chí và nhận xét ngắn. Ghi rõ đây là điểm tham khảo, giáo viên có quyền sửa.
- **Lưu kết quả:** mặc định lưu trên máy học sinh (localStorage), không thu thông tin cá nhân. Nếu giáo viên cần bảng điểm cả lớp: học sinh nhập mã lớp và số thứ tự, kết quả ghi vào Google Sheet qua Apps Script hoặc Cloudflare D1. Phần này là tùy chọn.

### Bảo vệ khóa và ngân sách

- Khóa lưu bằng `wrangler secret put`, không bao giờ đưa vào HTML, JS hay repo.
- Worker chỉ nhận yêu cầu từ `nguyenlam-011.github.io` (kiểm tra Origin/CORS).
- Giới hạn tần suất theo IP (ví dụ 20 câu hỏi mỗi 10 phút), giới hạn độ dài câu hỏi và độ dài trả lời.
- Thêm Cloudflare Turnstile (miễn phí) để chặn bot tự động.
- Đặt hạn mức chi tiêu hằng tháng trong Claude Console để không bao giờ vượt ngân sách.
- Lời nhắc hệ thống giới hạn chủ đề: chỉ lịch sử Quảng Trị và nội dung trang, từ chối nhẹ nhàng câu ngoài lề.

## Lịch trình theo tuần

Mỗi giai đoạn kết thúc bằng một pull request để Mai duyệt rồi mới lên trang, nên có thể dừng hoặc đổi thứ tự sau bất kỳ tuần nào.

*(Biểu đồ: lịch 6 tuần · 4 giai đoạn — xem bản gốc trên Claude Doc)*

**Tuần 0 (17–20/12): Chuẩn bị**

- Mai chốt các quyết định ở mục cuối; tạo tài khoản Claude Console (đặt hạn mức chi tiêu) và Cloudflare.
- Đo PageSpeed Insights hiện tại để có số liệu “trước”.

**Tuần 1 (21–27/12): GĐ1, tối ưu bản đồ**

- Tách 11 ảnh base64 ra file, chuyển WebP, tải lười.
- Rút gọn ranh giới tỉnh, tách file `.geojson`.
- Còn 1 bản đồ chính, nút “Xem trên bản đồ” ở từng di tích, thêm gom ghim (cluster).
- Tách mã trang khỏi Leaflet, bỏ CSS trùng, thay hẹn giờ bằng `ResizeObserver`, dọn `main.js`/`style.css` cũ.
- Đo lại PageSpeed, mở PR để Mai duyệt.

**Tuần 2 (28/12–03/01): GĐ2a, chatbot phía máy chủ**

- Gom nội dung trang và báo cáo thành nguồn kiến thức; viết lời nhắc hệ thống.
- Dựng Worker: khóa trong Secrets, kiểm tra Origin, giới hạn tần suất, Turnstile, caching, trả lời dạng stream.

**Tuần 3 (04–10/01): GĐ2b, giao diện chat và kiểm thử**

- Khung chat, câu hỏi gợi ý theo di tích, liên kết về mục nguồn.
- Giáo viên thử 30–50 câu khó, chỉnh lời nhắc theo lỗi gặp phải.

**Tuần 4 (11–17/01): GĐ3a, ngân hàng câu hỏi và trang làm bài**

- AI soạn nháp khoảng 140 câu trắc nghiệm, giáo viên duyệt, lưu `quiz.json`.
- Trang làm bài: đề 10 câu ngẫu nhiên, chấm ngay, giải thích và liên kết đọc lại.

**Tuần 5 (18–24/01): GĐ3b, chấm tự luận bằng AI**

- Chấm theo thang 4 tiêu chí × 0–2 điểm, hiện điểm từng tiêu chí và nhận xét.
- Bảng điểm cả lớp nếu Mai chọn làm.

**Tuần 6 (25–31/01): GĐ4, thử với lớp và cập nhật báo cáo**

- Thử với 1–2 lớp, ghi nhật ký lỗi, sửa.
- Cập nhật báo cáo KHKT: số liệu tải trang trước/sau, mô tả chatbot và bài kiểm tra, sửa câu về cluster cho khớp.

## Chi phí, rủi ro và việc cần quyết

Chi phí AI cho một đợt thử nghiệm 280 học sinh, mỗi em hỏi 10 câu (2.800 câu hỏi), ước tính khoảng 55 USD với Opus 5.5 hoặc khoảng 9 USD với Haiku 5.5. Đây là số gần đúng, tính theo bảng giá API tháng 11/2026 và nguồn kiến thức khoảng 30.000 token có bật caching. Phần còn lại đều miễn phí: GitHub Pages, Cloudflare Worker (100.000 lượt/ngày, [bảng giá Cloudflare](https://developers.cloudflare.com/workers/platform/pricing/)), Turnstile, chấm trắc nghiệm trên trình duyệt.

| Mô hình | Giá vào / ra (USD cho 1 triệu token) | Ước tính mỗi câu hỏi | 2.800 câu hỏi |
| --- | --- | --- | --- |
| Claude Opus 5.5 | 4 / 20 | khoảng 0,02 USD | khoảng 55 USD |
| Claude Haiku 5.5 | 0,10 / 0,50 | khoảng 0,003 USD | khoảng 9 USD |

### Rủi ro và cách giảm

- **AI trả lời sai sự kiện lịch sử:** chỉ cho trả lời từ nguồn đã duyệt, luôn kèm liên kết mục nguồn, ghi rõ “câu trả lời do AI tạo, hãy đối chiếu”. Giáo viên thử trước 30–50 câu hỏi khó.
- **Học sinh dùng bot để chép đáp án:** chế độ gợi mở cho câu ôn tập; bài kiểm tra không mở chatbot trong lúc làm.
- **Lộ khóa hoặc bị gọi lén tốn tiền:** khóa chỉ ở Worker, khóa Origin, giới hạn tần suất, hạn mức chi tiêu trong Console.
- **Dữ liệu học sinh là người chưa thành niên:** không thu họ tên hay email; nếu cần bảng điểm lớp thì chỉ dùng mã lớp và số thứ tự. Tài khoản API do người lớn (giáo viên hoặc nhà trường) đứng tên và tuân thủ chính sách sử dụng của Anthropic.
- **Mạng yếu ở trường:** trắc nghiệm và bản đồ vẫn chạy khi AI không phản hồi; chatbot báo lỗi thân thiện.

### Mai cần quyết

- [ ] Dùng Opus 5.5 (chất lượng cao hơn) hay Haiku 5.5 (rẻ hơn khoảng 6 lần) cho chatbot và chấm tự luận.
- [ ] Ai đứng tên tài khoản Claude API và Cloudflare, và trả phí.
- [ ] Có cần bảng điểm cả lớp cho giáo viên không, hay chỉ cần học sinh tự xem điểm.
- [ ] “Sơ đồ” có đúng là phần bản đồ di tích không.
- [ ] Có muốn mình bắt tay sửa mã luôn không. Khi đó mình cần quyền ghi vào repo, và sẽ mở pull request để Mai duyệt trước khi lên trang.
