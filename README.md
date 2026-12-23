# Đất lửa Quảng Trị — Triển lãm di tích số

Trang triển lãm 7 di tích lịch sử kháng chiến tỉnh Quảng Trị, kèm:

- **Bản đồ di tích**: một bản đồ tổng quan có ranh giới tỉnh sau sáp nhập, gom ghim gần nhau, chỉ đường bằng Google Maps. Ở mỗi di tích có nút "Xem trên bản đồ" để bay tới đúng ghim.
- **Hành trình khám phá lịch sử** (`/di-tich.html`): mỗi di tích là bốn chặng gồm câu chuyện có thuyết minh, dòng thời gian, giải mã bí ẩn từ ba manh mối và trò chơi ba cấp.
- **Nhà sử học trẻ Quảng Trị** (`/nha-su-hoc-tre.html`): Dấu ấn lịch sử, Huy hiệu nhà sử học trẻ, Bảng vàng tuổi trẻ Quảng Trị, tuyến khám phá và chứng nhận in được.
- **Mã QR tại di tích** (`/ma-qr.html`): in mã đặt ở từng điểm; học sinh quét là mở đúng hành trình và được ghi nhận đã đến tận nơi.
- **Chatbot AI "Hướng dẫn viên Đất lửa"**: học sinh hỏi đáp về sự kiện, di tích; AI chỉ trả lời dựa trên nội dung trang và luôn chỉ mục để đọc thêm. Trả lời trực tuyến bằng Claude API, hoặc bằng mô hình chạy ngay trên máy chủ.
- **Bài kiểm tra từng di tích** (`/kiem-tra.html`): mỗi di tích có 30 câu trắc nghiệm, mỗi đề rút ngẫu nhiên 10 câu, gửi bài là máy chủ chấm ngay (đáp án không gửi xuống trình duyệt trước khi nộp). Không cần mã lớp hay số thứ tự.
- **Trang giáo viên** (`/giao-vien.html`): xem kết quả làm bài theo di tích và tải CSV, sửa hoặc ẩn câu hỏi, duyệt câu trắc nghiệm do AI soạn nháp, ẩn hoặc gỡ tên trên Bảng vàng và tải danh sách CSV, xem câu hỏi học sinh gửi chatbot.
- **Cơ sở dữ liệu PostgreSQL** lưu câu hỏi, lớp, bài làm và nhật ký chatbot (ẩn danh).

Mã nguồn Node.js nằm cùng thư mục với trang tĩnh (`index.html`, `assets/`).

## Cấu trúc thư mục

```
index.html                 Nội dung trang triển lãm (chỉ HTML, khoảng 65 KB)
di-tich.html               Hành trình khám phá lịch sử của từng di tích
nha-su-hoc-tre.html        Dấu ấn lịch sử, Huy hiệu, Bảng vàng, chứng nhận
ma-qr.html                 In mã QR đặt tại di tích
khong-gian-3d.html         Không gian 3D của di tích, hiện có Thành cổ Quảng Trị (xem mục Không gian 3D)
robots.txt, sitemap.xml    Cho máy tìm kiếm: được đọc trang nào, danh sách trang cần tìm (xem mục Tìm trên Google)
opensearch.xml             Tìm di tích ngay trên thanh địa chỉ của trình duyệt (mở ô Tra cứu với ?q=)
favicon.ico, favicon.svg   Biểu tượng trang; apple-touch-icon.png cho iPhone, iPad
style.css                  Giao diện trang triển lãm
main.js                    Mã trang: mục lục, tìm kiếm, xem ảnh, đánh dấu câu ôn tập
map.js                     Bản đồ lịch sử (danh sách, tuyến, thẻ di tích, dòng thời gian) và nút "Xem trên bản đồ"; tọa độ 7 di tích ở đầu file
assets/images/             Ảnh di tích (.webp dùng trên trang, .jpg là bản gốc)
assets/images/chia-se/     Ảnh chia sẻ 1200 × 630 (Facebook, Zalo, Google) của từng trang, từng di tích
assets/data/               quang-tri.geojson: ranh giới tỉnh đã rút gọn (khoảng 12 KB)
  truong-thpt.json         Các trường có cấp THPT trong tỉnh, gợi ý cho ô Trường (xem mục Bảng vàng)
assets/data/hanh-trinh/    Nội dung Hành trình khám phá lịch sử: index.json (danh mục, tuyến) và mỗi di tích một file
assets/data/khong-gian/    Không gian 3D: góc máy của phim, tên địa điểm và thẻ tư liệu, mỗi di tích một file
assets/vendor/             Leaflet 1.9.4 và Leaflet.markercluster 1.5.3 (tự lưu, không gọi CDN); three.js 0.188.0 cho không gian 3D
web/                       Chatbot, trang kiểm tra, trang giáo viên
  journey-store.js         Tiến trình trên máy người dùng, cách tính điểm, sao, dấu ấn, huy hiệu
  journey.js, journey.css  Bốn chặng của một di tích và giao diện chung của các trang hành trình
  journey-home.js          Phần hành trình và tuyến khám phá trên trang triển lãm
  khong-gian-3d.js, .css   Không gian 3D: dựng mô hình bằng mã, phim có thuyết minh, thẻ tư liệu, nhập vai chú bộ đội
  nha-su-hoc-tre.js        Trang Nhà sử học trẻ Quảng Trị
  chon-truong.js           Ô Trường có danh sách các trường THPT trong tỉnh để chọn, vẫn gõ tay được
  ma-qr.js                 Tạo mã QR ngay trên trang
  cuon-trang.js            Nút nổi lên đầu trang, xuống cuối trang; dừng cuộn mà nút nổi (cả nút hướng dẫn viên AI) đè lên chữ, nút bấm thì tạm ẩn
server/                    Máy chủ Express: API chat, bài kiểm tra, Bảng vàng, giáo viên
  ai.js                    Lời nhắc cho chatbot và soạn câu trắc nghiệm; ưu tiên Claude, lỗi thì chuyển sang guide.js
  cert-identity.js         Nhận ra "cùng một học sinh, cùng một chứng nhận" để không sinh trang chứng nhận trùng
  claude.js                Kết nối Claude API: khóa, thử kết nối, giới hạn câu mỗi ngày, giải thích lỗi
  client-ip.js             IP thật của học sinh khi trang chạy sau Cloudflare (để giới hạn tần suất đúng từng người)
  guide.js                 Trả lời bằng câu soạn sẵn, trích tài liệu hoặc AI ngoại tuyến
  local-llm.js             Chạy mô hình ngoại tuyến (node-llama-cpp), hàng chờ câu hỏi
  migrate.js               Tạo, cập nhật bảng (db/schema.sql); máy chủ tự chạy mỗi lần khởi động
  pages.js                 Gửi các trang HTML, tự gắn mã phiên bản (?v=) vào CSS/JS để trình duyệt luôn tải bản mới
  retrieval.js             Tìm đoạn tài liệu liên quan để đưa cho mô hình ngoại tuyến
  seo.js                   Thẻ cho Google, Facebook của trang từng di tích: tiêu đề, mô tả, ảnh chia sẻ, JSON-LD
  site.js                  Đọc index.html làm nguồn kiến thức, đọc dữ liệu hành trình và câu hỏi kiểm tra
db/schema.sql              Cấu trúc bảng
db/cau-hoi-kiem-tra/       Câu hỏi của bài kiểm tra, mỗi di tích một file 30 câu (có đáp án, không phục vụ ra ngoài)
db/init.js, db/seed.js     Tạo bảng, nạp 7 di tích và 210 câu của bài kiểm tra
knowledge/                 Tài liệu bổ sung cho chatbot (tùy chọn)
models/                    Mô hình AI ngoại tuyến (.gguf), không đưa lên GitHub
scripts/tai-mo-hinh.js     Tải mô hình: npm run ai:model
scripts/chup-anh.js        Chạy thử Hành trình khám phá và chụp ảnh từng bước: npm run chup-anh (ảnh ở anh-kiem-thu/)
scripts/tao-anh-chia-se.js Vẽ lại ảnh chia sẻ và biểu tượng trang: npm run anh-chia-se
render.yaml                Cấu hình đưa lên Render (xem mục Đưa lên mạng)
test/                      Kiểm thử: npm test
```

Muốn sửa nội dung di tích thì sửa `index.html`; muốn dời ghim trên bản đồ thì sửa `places` trong `map.js`.

Muốn sửa câu hỏi của bài kiểm tra thì sửa trong trang giáo viên, mục Ngân hàng câu hỏi. Các file trong `db/cau-hoi-kiem-tra/` chỉ dùng để nạp câu mới: câu đã có trong cơ sở dữ liệu (nhận theo `id`) thì `npm run db:seed` giữ nguyên, kể cả khi thầy cô đã sửa. Số câu mỗi đề đặt ở `QUIZ_MCQ_COUNT`.

## Hành trình khám phá lịch sử

Tên gọi dùng thống nhất trên trang:

| Phần | Tên trên trang | Nằm ở |
| --- | --- | --- |
| Chương trình | Nhà sử học trẻ Quảng Trị | Đầu các trang hành trình, chứng nhận, tờ in mã QR |
| Chức năng | Hành trình khám phá lịch sử | `di-tich.html?id=<mã di tích>` |
| Phần ghi nhận | Dấu ấn lịch sử | `nha-su-hoc-tre.html#dau-an` |
| Phần thưởng | Huy hiệu nhà sử học trẻ | `nha-su-hoc-tre.html#huy-hieu` |
| Bảng xếp hạng | Xếp hạng thành viên tham gia (Bảng vàng) | `nha-su-hoc-tre.html#bang-vang` |
| Chứng nhận | Chứng nhận | `nha-su-hoc-tre.html#nhan-chung-nhan` |

Cách tính:

- **Điểm:** mỗi manh mối 10 điểm; giải mã đúng ngay lần đầu 30, lần hai 15; Cấp 1 tối đa 75, Cấp 2 tối đa 80, Cấp 3 tối đa 90. Trọn bảy di tích là 2.135 điểm.
- **Thời gian làm bài:** máy đo lúc trả lời ở ba cấp thử thách (Cấp 1, 3: từ lúc hiện câu hỏi tới lúc chọn đáp án, có đếm giờ thì mỗi câu tính tối đa bằng thời gian của câu; Cấp 2: lúc xếp mốc và lúc nối), không tính lúc đọc giải thích. Mỗi cấp giữ thời gian của lần được điểm cao nhất; chơi lại bằng điểm mà nhanh hơn thì lấy thời gian mới. Tìm manh mối, giải mã không tính giờ.
- **Sao:** vượt mỗi cấp được một sao, tối đa 21 sao.
- **Dấu ấn lịch sử:** giải mã bí ẩn và vượt Cấp 1 của di tích. Đã quét mã QR tại di tích thì dấu ấn có viền vàng.
- **Huy hiệu nhà sử học trẻ:** Người khám phá (từ 1 sao), Người am hiểu (từ 7 sao), Nhà sử học trẻ (từ 14 sao).
- **Chứng nhận:** có cho từng di tích (khi đã ghi Dấu ấn), từng tuyến khám phá và cả hành trình 7 di tích. Mỗi chứng nhận in được và tạo được ảnh PNG 1600 × 1000, ghi đơn giản: "Chứng nhận", họ tên, lớp, trường, "Đã đạt danh hiệu" và danh hiệu hoàn thành tương ứng (ví dụ "Hoàn thành hành trình khám phá Thành cổ Quảng Trị"), con dấu các di tích và ngày. Chứng nhận trên trang, bản in và ảnh không ghi điểm số, huy hiệu (trừ chứng nhận Huy hiệu) hay chữ "Triển lãm số"; ảnh chỉ ghi thêm địa chỉ trang khi chạy trên mạng thật. Ảnh tải về vẽ ngay trong trình duyệt (`web/anh-chung-nhan.js`), không gửi lên máy chủ; trên điện thoại hỗ trợ có thêm nút "Chia sẻ ảnh". Mở thẳng chứng nhận một di tích bằng `nha-su-hoc-tre.html#chung-nhan-<mã di tích>`.
- **Mục Chứng nhận (một ô duy nhất, cuối trang Nhà sử học trẻ):** ba ô nhập họ và tên, lớp, trường (tự điền sẵn, lưu chung với ô ghi tên Bảng vàng) và ba nút: Chia sẻ lên Facebook, Tải ảnh chứng nhận, Xem chứng nhận; chứng nhận mở ra ngay bên dưới. Chứng nhận ghi "Hoàn thành hành trình khám phá N di tích", mới có một di tích thì ghi thẳng tên di tích đó. Không cần ghi tên lên Bảng vàng, nhưng cần ít nhất một Dấu ấn lịch sử (giải mã bí mật và vượt Cấp 1 ở một di tích): có điểm, có sao mà chưa có Dấu ấn thì ô khóa và ghi rõ lý do. Mục Dấu ấn, Huy hiệu và mục xếp hạng không còn ô chứng nhận riêng; máy chủ vẫn nhận các trang chứng nhận Huy hiệu, Bảng vàng đã chia sẻ từ trước.
- **Chia sẻ lên Facebook:** học sinh đã ghi họ tên, lớp, trường bấm "Chia sẻ lên Facebook". Máy chủ tạo trang công khai `/chung-nhan/<mã>` (bảng `shared_certificates`, `server/routes/certificate.js`) rồi mở hộp chia sẻ của Facebook. Trang có đủ thẻ Open Graph: `og:title` "Chứng nhận: <họ tên> hoàn thành …", `og:description`, `og:image` 1910 × 1000 (khung 1,91 : 1, Facebook không cắt mất chữ), `og:url`, `og:locale vi_VN` và thẻ Twitter. Câu chữ và ảnh do máy chủ tự soạn, vẽ (`server/cert-image.js` dùng chung hàm vẽ với trang, phông trong `assets/fonts`), không nhận chữ hay ảnh tùy ý. Trang có `noindex` để họ tên học sinh không lên Google. Thầy cô xem và gỡ ở thẻ "Chứng nhận chia sẻ" của trang giáo viên. Khi chạy thật cần https và nên đặt `PUBLIC_URL=https://<tên miền>` trong `.env`; kiểm tra bản xem trước bằng công cụ Sharing Debugger của Facebook.
  - Mỗi học sinh, mỗi chứng nhận chỉ một trang (nhận theo loại chứng nhận và họ tên, lớp, trường viết gọn như Bảng vàng; chứng nhận Bảng vàng nhận theo máy đã ghi tên). Bấm chia sẻ lại, kể cả hôm khác hay khi huy hiệu đã lên, thì dùng lại trang cũ và giữ ngày cũ. Có thêm dấu ấn hay sửa cách viết họ tên, lớp, trường thì trang mới thay trang cũ: liên kết cũ tự chuyển sang trang mới, ảnh cũ vẫn giữ cho bài đã đăng. Dấu ấn gom cả các lần chia sẻ trước nên không ai làm chứng nhận của bạn khác ít dấu ấn đi được. Trang giáo viên mỗi học sinh, mỗi chứng nhận một dòng; gỡ là gỡ mọi bản.
  - Chưa đặt `PUBLIC_URL` thì liên kết lấy theo địa chỉ người xem đang mở. Sau Cloudflare hay proxy https, máy chủ đọc `CF-Visitor`, `X-Forwarded-Proto` để ghi đúng https (ghi nhầm http thì Facebook gặp vòng chuyển hướng http → https và bài chia sẻ không có ảnh).
  - Ảnh vẽ trên máy chủ (chừng 0,2 giây mỗi ảnh, phần nén chạy ngoài luồng chính nên trang vẫn trả lời người khác), giữ sẵn 40 ảnh vừa vẽ, vẽ tối đa 2 ảnh cùng lúc; mỗi địa chỉ mạng vẽ tối đa 120 ảnh mới / 10 phút.
  - Facebook chỉ hiện ảnh và tiêu đề khi tự đọc được trang chứng nhận, tức trang phải có địa chỉ trên mạng. Liên kết `localhost`, `127.0.0.1`, `192.168.…`, `10.…` hoặc tên máy trong mạng trường thì Facebook không vào được, hộp đăng bài sẽ trống. Khi đó nút "Chia sẻ lên Facebook" không mở Facebook nữa mà tự tải ảnh chứng nhận về, hiện liên kết kèm nút sao chép và báo em đăng ảnh lên Facebook; trang `/chung-nhan/<mã>` cũng ẩn nút Facebook và báo lý do. Facebook không cho trang khác điền sẵn chữ vào bài viết, chữ trong bài do học sinh tự gõ.

Tiến trình (và họ tên, lớp, trường nếu học sinh tự ghi) lưu trong trình duyệt của máy đang dùng. Chỉ gửi lên máy chủ sau khi học sinh tự bấm ghi tên lên Bảng vàng.

### Bảng vàng tuổi trẻ Quảng Trị

Không cần tạo lớp hay phát mã lớp.

1. Học sinh mở Bảng vàng, ghi **họ và tên, lớp, trường** một lần rồi bấm "Ghi tên lên Bảng vàng". Lần sau trang tự điền sẵn; chứng nhận cũng in họ tên, lớp, trường này. Ai chỉ muốn in chứng nhận thì bấm "Chỉ lưu trên máy này", không gửi đi đâu.
   Bấm ghi tên lúc mất mạng hay máy chủ đang bận: trang báo rõ, máy nhớ lại và tự ghi tên lên bảng khi gửi được (thử lại giãn dần tới 5 phút, có mạng trở lại thì gửi ngay, đóng trang mở lại hôm sau vẫn gửi), học sinh không phải bấm lại. Gửi lại bao nhiêu lần cũng chỉ là một tên. Sửa họ tên, lớp, trường lúc mất mạng cũng vậy. Đang chờ mà bấm "Chỉ lưu trên máy này" thì thôi ghi tên.
   Ô **Trường** (ở đây và ở ô Chứng nhận) có sẵn danh sách các trường có cấp THPT trên địa bàn tỉnh, chia theo Quảng Bình cũ và Quảng Trị cũ, theo sắp xếp trường năm học 2026–2027: bấm vào ô là hiện, gõ vài chữ (có dấu hay không đều được) là lọc, mũi tên lên/xuống rồi Enter để chọn. Gõ tên trường cũ đã sáp nhập (ví dụ Trần Thị Tâm) thì ra trường mới (THPT Hải Lăng). Trường không có trong danh sách thì cứ gõ tên như bình thường.
   Sửa danh sách ở `assets/data/truong-thpt.json`: mỗi trường có `name` (viết như "THPT Minh Hóa", trang tự thêm chữ "Trường"), `place` (xã, phường), `note` (hiện dưới tên, ví dụ "đã sáp nhập THPT Trần Thị Tâm") và `formerly` (tên cũ, chỉ để tìm). Giữ thứ tự theo tên riêng; `npm test` báo nếu sai khuôn hay trùng trường.
2. Điểm, huy hiệu (tính từ số sao), số dấu ấn và thời gian làm bài tự điền, học sinh không phải gõ. Từ khi ghi tên, mỗi lần điểm tăng (hay chơi lại bằng điểm mà nhanh hơn) máy tự gửi lên (gom lại, nhiều nhất 20 giây một lần); mở trang Bảng vàng cũng gửi điểm mới nhất. Máy chủ giữ mức cao nhất.
3. Bảng xếp hạng từng học sinh (không xếp tập thể lớp, trường; không cần mã lớp, số thứ tự), hiện 20 hạng đầu; ai ngoài top 20 vẫn thấy hàng của mình. Các cột: Hạng, Học sinh, Huy hiệu, Dấu ấn, Điểm, **Thời gian hoàn thành**: tổng thời gian làm bài của các cấp thử thách đã có điểm ở mọi di tích (ví dụ "12 phút 05 giây"), dòng nhỏ bên dưới là lúc đạt (giờ Việt Nam, dạng "13:05, 18/12/2026"). Màn hình hẹp (từ 960 px trở xuống) thì thời gian hoàn thành thành dòng nhỏ dưới tên.
   **Xếp hạng:** điểm cao trước; **bằng điểm thì ai làm bài nhanh hơn đứng trên**; máy chơi từ bản cũ chưa đo được thời gian thì đứng sau các bạn cùng điểm (chơi lại một cấp bằng hay hơn kỷ lục cũ là đo được); vẫn bằng thì ai đạt trước đứng trên. Số sao không dùng để xếp. Điểm tăng thì máy chủ lấy thời gian đi cùng số điểm mới, dù chậm hơn; bằng điểm thì chỉ nhận thời gian nhanh hơn. Trang giáo viên xếp y như vậy và có thêm cột thời gian làm bài, cả trong tệp CSV.
   API vẫn trả thêm số liệu gom theo lớp, trường (cách viết khác nhau vẫn gom đúng: "10A1" và "lớp 10a1" là một lớp; "THPT Đông Hà", "Trường THPT Đông Hà" và "Trung học phổ thông Đông Hà" là một trường).
4. Học sinh sửa họ tên, lớp, trường hoặc tự gỡ tên khỏi bảng bất cứ lúc nào. Mỗi máy giữ một chuỗi ngẫu nhiên, máy chủ chỉ lưu bản băm của chuỗi đó, nên chỉ máy ấy sửa hay gỡ được tên mình. Đổi máy thì là một dòng mới.

Họ tên, lớp, trường (cùng điểm, huy hiệu, số dấu ấn, thời gian làm bài và lúc đạt) hiện **công khai** trên bảng; trang có ghi rõ điều này ngay dưới ô nhập. Thầy cô theo dõi ở trang giáo viên, mục **Bảng vàng**: **Ẩn** (không hiện, máy học sinh vẫn gửi điểm, bấm "Hiện lại" là hiện) hoặc **Gỡ** (xóa họ tên và điểm khỏi máy chủ; máy đó thôi tự gửi, học sinh muốn lên bảng lại phải tự ghi tên). Tên có vài từ tục rõ nghĩa tự bị ẩn chờ thầy cô xem; bộ lọc này thô, không thay được việc thầy cô kiểm tra bảng.

Điểm được tính trên máy học sinh nên người rành máy tính có thể sửa. Chỉ dùng Bảng vàng để khích lệ, không dùng chấm điểm.

**Lưu ở đâu:** mỗi máy đã ghi tên là một dòng trong bảng `honor_board` của PostgreSQL trên máy chủ (họ tên, lớp, trường, điểm, sao, số dấu ấn, thời gian làm bài, lúc đạt), nên bao nhiêu học sinh tham gia cũng đối chiếu, xếp hạng chung được; tiến trình chi tiết từng cấp vẫn chỉ ở trên máy học sinh. Đã chạy thử 300 máy trên cùng một mạng bấm ghi tên trong cùng một lúc rồi cùng gửi điểm: đủ 300 dòng, không trùng, điểm và thời gian đúng, hạng ở trang công khai và trang giáo viên khớp nhau (máy nào lúc đầu không kết nối được thì tự gửi lại, vẫn lên bảng). Trang giáo viên hiện **mọi** học sinh (tối đa 2000 dòng) kèm cột **Hạng** như trên bảng (tên đang ẩn không tính hạng); tải CSV có cột `hang` để đối chiếu.

Mỗi địa chỉ mạng ghi được tối đa 300 tên mới / 10 phút và 5000 lần gửi điểm, gỡ tên / 10 phút (cả trường thường ra mạng chung một địa chỉ; ai đó tạo hàng loạt tên giả thì bị chặn). Máy đã có tên gửi điểm thì không tính vào hạn mức tên mới; bị chặn thì máy học sinh tự nhớ và ghi lại sau vài phút, không mất tên hay điểm. Tổ chức cho rất đông học sinh cùng ghi tên trên một mạng thì nâng `BOARD_NEW_NAMES_PER_10_MIN` và `BOARD_POSTS_PER_10_MIN` trong `.env` rồi khởi động lại máy chủ.

Cơ sở dữ liệu tạo từ bản cũ chưa có bảng này: máy chủ tự tạo khi khởi động (giống `npm run db:init`), không mất dữ liệu; bảng xếp hạng cũ theo mã lớp được bỏ nếu chưa có ai ghi điểm, còn điểm thì giữ nguyên.

### Sửa nội dung, thêm video và ảnh

Sửa file `assets/data/hanh-trinh/<mã di tích>.json` rồi tải lại trang là thấy. Nội dung hiện có rút từ `index.html` (Tài liệu Giáo dục địa phương); sửa hay thêm đều phải đối chiếu tài liệu gốc và ghi nguồn ở mục `source`. Chạy `npm test` để bắt lỗi nhập liệu.

- **Video 60–90 giây:** đặt file vào `assets/video/`, điền đường dẫn vào `story.video`, ví dụ `"video": "assets/video/thanh-co.mp4"`. Video thay cho chuỗi cảnh; xem hết video thì mở các manh mối nằm trong câu chuyện.
- **Ảnh Ngày ấy – Bây giờ:** hai ảnh chụp cùng góc, cùng tỉ lệ. Thêm mục sau vào file của di tích, phải ghi nguồn cả hai ảnh thì test mới đạt:

  ```json
  "compare": {
    "then": { "image": "assets/images/thanh-co-1972.webp", "alt": "Mô tả ảnh xưa", "source": "Nguồn ảnh xưa" },
    "now": { "image": "assets/images/thanh-co-2026.webp", "alt": "Mô tả ảnh nay", "source": "Người chụp, ngày chụp" }
  }
  ```

### Không gian 3D

Mở ở `khong-gian-3d.html?id=thanh-co`, lối vào là nút "Không gian 3D" và thẻ ở chặng 01 của trang hành trình Thành cổ.

- **Mô hình dựng hoàn toàn bằng mã** trong `web/khong-gian-3d.js` (three.js), không dùng tệp mô hình, ảnh hay lời dẫn của trang khác: tường thành mỗi cạnh 540 m (chu vi 2.160 m), bốn pháo đài góc, bốn cổng, hào nước, sông Thạch Hãn, phố phường, cây cối. Có ba thời kỳ (Thời Nguyễn, 1972, Hôm nay) và ban đêm. Hôm nay dựng theo ảnh chụp thực tế (sửa trong `MEM`, `buildMemorial`, `buildAxis`): Đài tưởng niệm giữa thành (gò tròn có hầm vòm, hai cầu thang, sân thượng, đình mái vàng, tháp đồng nụ sen đỏ), trục lát đá từ Cổng Tiền có bồn cây, bồn hoa, hàng tùng, đèn, nhà mái ngói đỏ cạnh sân cổng, tường gạch thấp trên lũy cỏ, hào phủ rêu; vị trí hầm phụ, chiều cao tháp, chỗ đặt nhà là ước theo ảnh. Năm 1972 là vùng khói lửa không ngớt: xác xe tăng cháy, từng đoàn xe tăng chạy vòng quanh thành quay tháp pháo bắn vào trong, ụ pháo mặt đất, súng cối, súng máy phòng không thay nhau nhả đạn, pháo cao xạ quay theo máy bay và bắn lên, từng tốp máy bay phản lực bổ nhào ném bom, trực thăng bắn rốc két, chừng một hai phút một tốp máy bay ném bom lớn rải thảm (ngoài phim), xác máy bay rơi ngoài hào, thuyền chở bộ đội qua lại sông Thạch Hãn chòng chành giữa những cột nước bom (có tốp máy bay riêng ném bom xuống khúc sông; bom đạn nào rơi xuống sông cũng thành cột nước), nhiều chiến sĩ bơi qua sông, có người giơ súng khỏi mặt nước, bom nổ gần thì ngụp xuống rồi trồi lên (số người bơi trong `WAR.swimmers`, đoạn sông trong `MIL.swim`). Bấm thẻ Vượt sông Thạch Hãn thì ống kính bay tới một tốp bộ đội vừa xuống nước ở bờ tây rồi đi theo tốp bơi sang bờ phía thành, bom rơi quanh (`swimTour`). Bấm thẻ Bộ đội xung phong thì ống kính hạ xuống gần một tổ xung kích trong thành và đi theo tổ vọt tiến (`assaultTour`, dùng `squad.groups`); hôm nay có ghe neo ven sông. Đó là hình dáng chung để gợi cảnh, không theo kiểu xe pháo hay vị trí có thật (sửa trong mục `MIL`, số xe, số máy bay theo máy mạnh yếu trong `WAR` của `web/khong-gian-3d.js`). Bấm thẻ Xe tăng (tên trên bản đồ hay nút ở thanh Đi tới) thì ống kính bay tới đường vòng trước Cổng Tiền: hai xe tăng đi trước đang chạy, xe thứ ba nổ máy chạy theo giữ khoảng cách chừng 20 m, ống kính đi theo đoàn xe (vẫn kéo xoay, lăn chuột được) tới khi đóng thẻ hay chọn chỗ khác (`tankColumnTour`, chỗ bắt đầu là `MIL.column`). Năm 1972 còn có lớp "Tuyến giữ thành, hướng phản kích" (`FRONT`, `buildFront`): chiến hào chữ chi có bao cát ở ba phía đất liền ngoài hào, ba mũi tên xanh chỉ hướng quân Mỹ – Sài Gòn phản kích từ phía đất liền đối diện sông, vệt đỏ là đường tiếp viện qua sông Thạch Hãn vào Cổng Hữu; chừa đường xe tăng chạy và ụ pháo. Cảnh 1972 có hơn hai trăm bộ đội dựng đủ khớp (máy yếu ít hơn), cùng hình với chú bộ đội nhập vai, vẽ chung bằng InstancedMesh: người giữ từng mảng tường, giữ lòng Cổng Tiền, người chỉ huy, mười ba khẩu pháo mặt đất xếp thành từng trận địa hai, ba khẩu, mỗi khẩu luôn đủ bốn chiến sĩ (người ngắm quỳ bên khóa nòng, người nạp đạn giữa hai càng, người chỉ huy đứng quan sát bằng ống nhòm, một người ngồi chuẩn bị đạn; `MIL.guns`, `milCrewSpots`), kíp lính ở pháo cao xạ, súng cối, súng máy, người trong hố bom và chiến hào, người đứng hay quỳ bắn trên bốn pháo đài góc; các tổ xung kích trong thành xông từ giữa thành lên chân lũy theo lối vọt tiến (nửa tổ chạy, nửa tổ quỳ, nằm yểm trợ rồi đổi phiên), tổ ngoài thành chạy hàng dọc trên dải đất giữa hào nước và chiến hào rồi nhảy vào chiến hào bắn ra ngoài (sửa trong `SQUAD`, `placeSquad`, `ASSAULT`, `ASSAULT_SPECS`, `placeAssault`). Vị trí, đường chạy do mô hình tự đặt, không phải vị trí có thật. Ngoài ra hễ chọn 1972 là thấy hàng nghìn chiến sĩ cầm súng khắp trận địa, không cần bấm Nhập vai (máy thường chừng 1.700 người, máy yếu chừng 500, `ARMY`): trong thành từng tốp dàn hàng ngang chạy lên, dừng quỳ, nằm, đứng bắn rồi chạy tiếp tới chân lũy, giữ một lúc rồi lui về; ngoài thành đông người trong chiến hào bắn ra, từng tốp chạy hàng dọc giữa hào và chiến hào. Các dáng (sáu nhịp chạy, đứng, quỳ, nằm bắn) đúc sẵn từ cùng hình chú bộ đội, vẽ bằng InstancedMesh (`armyKit`, `placeArmy`, `updateArmy`). Hai thẻ "Tuyến giữ thành", "Hướng phản kích" lấy tư liệu ngoài tài liệu chung nên ghi nguồn riêng (`source`, hiện ở cuối thẻ): Báo Quân khu 4, bài "81 ngày đêm bảo vệ Thành cổ Quảng Trị: Khúc tráng ca bất tử" (baoquankhu4.com.vn) và VietnamPlus, bài "Thạch Hãn - dòng sông linh thiêng đầy máu và hoa trong mùa Hè đỏ lửa" (vietnamplus.vn). Hướng mũi tên, vị trí chiến hào chỉ để hình dung chung. Màn mở đầu ghi rõ đây là mô hình minh họa: hình khối, kích thước chỉ gần đúng; cảnh 1972 không dựng lại đúng vị trí hố bom, xe pháo hay trận đánh. Không lấy mô hình, ảnh, lời dẫn hay mã của trang khác khi chưa được phép bằng văn bản.
- **Phim có thuyết minh** (khoảng hai phút): mỗi cảnh câu chuyện của chặng 01 là một chương, dùng lại đúng bài MP3 của chặng 01. Lời phải khớp từng chữ, `npm test` báo nếu lệch. Không có MP3 thì máy đọc bằng giọng tiếng Việt của trình duyệt, không có giọng thì chạy chữ. Xem hết một chương (bỏ qua khi đã xem hơn 60% cũng tính) thì ghi nhận như ở trang hành trình và nhặt manh mối nằm ở cảnh đó.
- **Đọc từng địa điểm:** bấm tên một địa điểm (hoặc thêm nút "Nghe đọc" trên thẻ) thì trang đọc lời của địa điểm đó bằng MP3 tạo sẵn từ Vbee, lưu ở `assets/audio/khong-gian/<mã>/` kèm danh sách `assets/audio/khong-gian/<mã>.json`. Lời đọc là `say` của địa điểm (và `says.<thời kỳ>` khi địa điểm có lời riêng cho thời kỳ), viết số thành chữ như ở chặng 01. Sửa `say`/`says` hay `text`/`texts` thì chạy `node scripts/tao-thuyet-minh.js --khong-gian` (cần `VBEE_APP_ID`, `VBEE_TOKEN` trong `.env`; chỉ tạo lại mục đã đổi), nếu không `npm test` báo và trang tạm không đọc địa điểm đó. Thẻ có nút thu gọn (mũi tên cạnh nút ×): thẻ co lại còn một dòng tên để xem mô hình, nhất là trên điện thoại, lời đọc vẫn tiếp tục và có vạch sóng nhấp nháy; chạm vào dòng tên hay bấm lại mũi tên thì thẻ mở ra. Nút × đóng thẻ và dừng đọc. Thẻ giữ kiểu thu gọn cho các lần mở sau tới khi tải lại trang, và luôn nằm ngay dưới hàng nút trên cùng (`placeInfo` đo thật, vì hàng nút có thể xuống hai dòng).
- **Tự khám phá:** kéo để xoay, lăn chuột hoặc chụm hai ngón để lại gần, bấm tên địa điểm để đọc thẻ tư liệu, thanh "Đi tới" để bay tới từng nơi. Nút "Nhập vai": bạn là chú bộ đội đi trong thành, W A S D hoặc mũi tên để đi, Shift chạy nhanh, Space nhảy, C ngồi, Z nằm (điện thoại có cần điều khiển và nút nhảy, ngồi, nằm); hôm nay leo được cầu thang lên sân thượng Đài tưởng niệm, vào tới cửa hầm chính, không đi xuyên gò cỏ, bồn cây. Âm thanh nền, tiếng nổ và nhạc phim tổng hợp ngay trong trình duyệt, không tải tệp.
- **Mưa:** nút "🌧 Mưa" cạnh nút "Ban đêm", chỉ là thời tiết minh họa, không theo tư liệu nào của lịch sử. Bật lên thì trời xám, có sương mù, nhà cửa mặt đất sẫm lại và bóng hơn (`rainyPreset`, hệ số trong `RAIN_LOOK`; `applyWet`); hạt mưa là 9.000–15.000 vệt (máy yếu ít hơn) dựng ngay trong bộ đổ bóng, mỗi vệt luôn rộng khoảng 1 điểm ảnh, nên máy không phải tính từng hạt (`buildRain`, `updateRain`, số hạt `RAIN_N`): lớp xa phủ cả khung hình theo khoảng cách ống kính, lớp gần sát đất cho cảnh nhập vai; mặt sông và hào gợn vòng tròn theo giọt mưa (`addRipples`); tiếng mưa ba lớp nhiễu lọc, chim và dế im bặt (`sound.rain`); thỉnh thoảng chớp sáng rồi sấm rền sau vài giây (`sound.thunder`; người bật "giảm chuyển động" của hệ điều hành chỉ nghe sấm, không thấy chớp). Phim thuyết minh luôn chiếu trời khô. Không dùng tệp ảnh hay âm thanh nào thêm, mọi thứ sinh bằng mã.
- **Sửa nội dung:** `assets/data/khong-gian/<mã>.json`. Tọa độ tính bằng mét, gốc ở giữa thành, Cổng Tiền ở phía +z. `chapters`: cảnh (`scene`), thời kỳ (`era`), lúc (`time`: `ngay`, `chieu`, `dem`), hiệu ứng (`fx`: `phao`, `b52`, `phao-sang`, `hoa-dang`), đường bay (`path`, mỗi điểm là [x, y, z, nhìn x, nhìn y, nhìn z]). `hotspots`: tên, tọa độ, góc máy, lời tư liệu (`text`, hoặc `texts` theo từng thời kỳ), `eras` nếu chỉ hiện ở vài thời kỳ. Lời tư liệu phải lấy từ tài liệu gốc. Thẻ ở trang hành trình đọc mục `space3d` trong `assets/data/hanh-trinh/<mã>.json`. Muốn tìm góc máy thì mở trang, gõ `KG.view("<mã địa điểm>")` hoặc `KG.look([x, y, z], [x, y, z])` trong Console.
- **Thư viện:** three.js 0.188.0 (giấy phép MIT, `assets/vendor/three-0.188.0/LICENSE`), nạp qua importmap trong `khong-gian-3d.html`. Nâng phiên bản thì chép vào thư mục mới mang số phiên bản rồi sửa importmap: đường dẫn mới nên trình duyệt không dùng nhầm bản cũ trong bộ nhớ đệm.
- **Máy yếu:** điện thoại và máy ít bộ nhớ dùng bản nhẹ (ít nhà, cây, đèn hơn); máy chậm thì trang tự giảm độ phân giải. Trình duyệt không mở được đồ họa 3D (WebGL) hay quá cũ thì trang báo và chỉ về trang hành trình.

### Thêm một di tích

1. `index.html`: thêm bài `<article class="exhibit" id="<mã>">` kèm nút `journey-cta` như các bài khác.
2. `map.js`: thêm tọa độ vào `places`.
3. `assets/data/hanh-trinh/`: chép một file `.json` có sẵn thành `<mã>.json` rồi thay nội dung; thêm di tích vào `sites` của `index.json` theo đúng thứ tự trên trang, và vào `stops` của tuyến nếu có.
4. `db/cau-hoi-kiem-tra/<mã>.json`: 30 câu của bài kiểm tra.
5. `sitemap.xml`: thêm dòng `di-tich.html?id=<mã>`; chạy `npm run anh-chia-se` để có ảnh chia sẻ cho di tích mới.
6. Chạy `npm test`. Vài test ghi sẵn số lượng (7 di tích, 210 câu trắc nghiệm, 15 mục, 12 ảnh): sửa theo số mới. Test đạt thì chạy `npm run db:seed`.

Thẻ ở trang chủ, ghim bản đồ, ô dấu ấn, điểm tối đa và mã QR tự có thêm di tích mới. Riêng mốc sao của ba huy hiệu đặt cố định ở `BADGES` trong `web/journey-store.js`.

### In mã QR

Mở `ma-qr.html` (có lối vào từ trang giáo viên) **sau khi trang đã lên mạng**, kiểm tra ô địa chỉ là địa chỉ thật rồi bấm In. Mã in từ máy cá nhân (`localhost`) không quét được ở điện thoại khác; trang sẽ cảnh báo.

## Chạy trên máy (Windows, macOS, Linux)

Cần Node.js 20 trở lên và PostgreSQL 14 trở lên.

1. Cài thư viện: `npm install`
2. Tạo database. Có Docker thì mở Docker Desktop rồi chạy `docker compose up -d`. Không có Docker thì cài PostgreSQL, tạo user `datlua` mật khẩu `datlua` và database `datlua`.
3. Sao chép `.env.example` thành `.env`, điền `TEACHER_PASSWORD`. Để bật AI, điền `ANTHROPIC_API_KEY` (mục "Hướng dẫn viên AI trực tuyến") hoặc dùng AI ngoại tuyến.
4. Tạo bảng và nạp dữ liệu: `npm run db:init` rồi `npm run db:seed`
5. Chạy: `npm start`, mở http://localhost:3000

Chưa bật AI thì trang, bản đồ, bài kiểm tra vẫn chạy đầy đủ; chatbot chỉ trả lời bằng câu soạn sẵn và trích tài liệu.

Nếu máy báo "Không mở được cổng 3000", đổi `PORT` trong `.env` (ví dụ `PORT=8080`). Trên Windows, một số dải cổng bị hệ thống giữ riêng.

## Hướng dẫn viên AI trực tuyến (Claude API)

Khung chat "Hỏi hướng dẫn viên AI" ở trang chủ và trang từng di tích tự trả lời học sinh. Máy chủ chỉ chuyển câu hỏi tới Claude rồi nhận câu trả lời về, không phải chạy mô hình nào, nên VPS yếu vẫn dùng được và cả lớp hỏi cùng lúc không phải xếp hàng.

1. Đăng nhập Claude Console, [nạp tiền](https://platform.claude.com/settings/billing) rồi [tạo khóa API](https://platform.claude.com/keys/api-keys). Tiền nạp trước, dùng trong một năm, không hoàn lại, nên nạp ít một.
2. Mở `.env` trên máy chủ, dán khóa vào `ANTHROPIC_API_KEY=` và đặt `AI_PROVIDER=claude`.
3. Khởi động lại máy chủ. Nhật ký hiện "Claude: đã kết nối" là được. Trang giáo viên, thẻ Tổng quan, cũng báo tình trạng kết nối, lý do nếu lỗi và số câu đã trả lời trong ngày.

VPS Windows cài bằng `scripts/cai-dat-vps.ps1` thì chép bản mới lên rồi chạy lệnh dưới đây. Lệnh hỏi khóa nếu `.env` chưa có, tự sửa `.env`, khởi động lại và báo đã kết nối được hay chưa:

```
powershell -ExecutionPolicy Bypass -File scripts\cai-dat-vps.ps1 -TenMien <tên miền> -MoHinh claude
```

| Thiết lập trong `.env` | Ý nghĩa |
| --- | --- |
| `AI_PROVIDER` | `auto`: có khóa thì dùng Claude, chưa có thì dùng mô hình trong `models/`. `claude`: chỉ dùng Claude, không bao giờ nạp mô hình vào máy chủ. `local`: chỉ dùng mô hình trên máy chủ, kể cả khi đã điền khóa |
| `ANTHROPIC_API_KEY` | Khóa API, chỉ nằm trên máy chủ |
| `CLAUDE_MODEL` | `claude-opus-5-5` (mặc định), `claude-sonnet-5-5` hoặc `claude-haiku-5-5` |
| `CLAUDE_DAILY_LIMIT` | Số câu Claude trả lời tối đa mỗi ngày, mặc định 500; 0 là không giới hạn |
| `CLAUDE_TIMEOUT_SECONDS` | Claude chưa viết được chữ nào sau chừng này giây thì trả lời bằng tài liệu, mặc định 25 |

**Khi Claude không trả lời được** (khóa sai, hết tiền, mất mạng, quá tải, quá lâu, hết lượt trong ngày), học sinh vẫn có câu trả lời: câu soạn sẵn trong `knowledge/tra-loi-san.md`, không có thì trích đoạn tài liệu liên quan.

**Chi phí ước tính** theo bảng giá tháng 12/2026, với tài liệu khoảng 15.000 token và câu trả lời khoảng 600 token. Đây là số tính, chưa đo thật; xem số thật trong Claude Console.

| Mô hình | Một câu, lúc nhiều bạn hỏi liên tục | Một câu hỏi lẻ | Dùng hết 500 câu trong một ngày |
| --- | --- | --- | --- |
| `claude-opus-5-5` | 0,015 USD | 0,09 USD | 8–30 USD |
| `claude-sonnet-5-5` | 0,008 USD | 0,045 USD | 4–15 USD |
| `claude-haiku-5-5` | 0,0005 USD | 0,002 USD | dưới 1 USD |

Câu hỏi lẻ đắt hơn vì phải gửi lại cả tài liệu; các câu cách nhau dưới 5 phút dùng chung phần tài liệu đã gửi. Câu mở đầu mà bạn khác đã hỏi thì dùng lại câu trả lời cũ, không tốn tiền.

**Riêng tư:** câu hỏi và vài lượt hỏi đáp ngay trước đó được gửi tới Anthropic, không kèm họ tên, lớp, trường hay mã phiên. Khung chat ghi rõ điều này và nhắc học sinh không nhập thông tin cá nhân. Anthropic có [yêu cầu riêng với đơn vị phục vụ người dưới 18 tuổi](https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors): báo rõ đây là AI, có biện pháp bảo vệ trẻ em, và ghi trên trang việc tuân thủ quy định về trẻ em và dữ liệu cá nhân. Trang đã có hai điều đầu; phần tuyên bố tuân thủ do nhà trường soạn.

## AI ngoại tuyến (không cần khóa API)

Chatbot và phần soạn câu trắc nghiệm chạy được bằng mô hình ngôn ngữ đặt ngay trên máy chủ, không cần Internet và không tốn phí.

1. Tải mô hình (một lần, 4,6 GB): `npm run ai:model`. Tải dở thì chạy lại lệnh để tải tiếp.
2. Chạy `npm start`. Cửa sổ máy chủ hiện "AI ngoại tuyến sẵn sàng" là dùng được.

Khi không có `ANTHROPIC_API_KEY`, máy chủ tự dùng tệp `.gguf` trong `models/`. Có cả hai mà muốn dùng bản ngoại tuyến thì đặt `AI_PROVIDER=local`.

| Mô hình | Dung lượng | Nhận xét khi thử trên trang này |
| --- | --- | --- |
| Gemma 4 E4B (mặc định) | 4,6 GB | Trả lời bám tài liệu, từ chối đúng câu ngoài chủ đề. Chữ đầu tiên sau 3–8 giây, cả câu 13–26 giây |
| Qwen2.5 1.5B (`npm run ai:model -- nhe`) | 1,1 GB | Nhanh hơn (1–12 giây) nhưng hay sai quy tắc và có lúc nhầm sự kiện giữa hai di tích. Chỉ nên dùng khi máy yếu |

Đo trên laptop Intel Core Ultra 7 268V, card đồ họa tích hợp Arc 140V, RAM 32 GB, mỗi mô hình vài câu hỏi. Máy không có card đồ họa phù hợp sẽ chạy bằng CPU và chậm hơn nhiều.

Cần biết trước khi dùng trong lớp:

- Máy chỉ trả lời **một câu mỗi lúc**, các bạn khác xếp hàng và thấy số câu đứng trước. Quá 8 câu chờ thì chatbot báo bận. Cả lớp hỏi cùng lúc thì nên dùng Claude.
- Câu trắc nghiệm do AI soạn chỉ là bản nháp, thầy cô duyệt kỹ rồi mới cho dùng.
- Gói Free của Render không đủ bộ nhớ để chạy mô hình này, nên bản trên mạng vẫn cần `ANTHROPIC_API_KEY`.

## Đưa lên mạng (gợi ý miễn phí)

GitHub Pages chỉ chạy trang tĩnh, không chạy được Node.js và PostgreSQL. Gợi ý:

1. **Database:** tạo dự án trên [Neon](https://neon.com/docs/introduction/free-plan) (gói Free 1 GB, không hết hạn), chọn vùng Singapore cho gần Việt Nam. Sao chép chuỗi kết nối (dạng `postgresql://...`).
2. **Máy chủ:** đưa repo lên GitHub, vào [Render](https://render.com/docs/free) → New → **Blueprint**, chọn repo. Render đọc `render.yaml` và hỏi 3 giá trị: `DATABASE_URL` (chuỗi Neon), `ANTHROPIC_API_KEY`, `TEACHER_PASSWORD`.
3. Bước build tự chạy `npm run db:init && npm run db:seed`, vì gói Free của Render không có Shell. Chạy lại nhiều lần không bị trùng dữ liệu.
4. Gói Free ngủ sau 15 phút không có truy cập và mất khoảng 1 phút để thức dậy, nên mở trang trước giờ học vài phút. Không nên dùng Postgres miễn phí của Render vì bị xóa sau 30 ngày.

Muốn giữ trang ở GitHub Pages: mở `web/config.js`, điền địa chỉ máy chủ Render vào `DLQT_API_BASE`. Chatbot sẽ gọi sang máy chủ; nút "Kiểm tra" nên trỏ thẳng tới địa chỉ máy chủ. Bản đồ chạy được cả trên GitHub Pages vì Leaflet và ranh giới tỉnh đã nằm trong repo.

### Cập nhật bản mới lên máy chủ

Máy chủ tự gắn mã phiên bản vào đường dẫn mọi file CSS và JS trong trang, ví dụ `web/journey.js?v=3f9a1c2b7d`. Mã tính từ nội dung file (`server/pages.js`), nên sửa file nào thì đường dẫn file đó đổi theo. Chép bản mới lên máy chủ xong, người xem chỉ cần tải lại trang là chạy bản mới, kể cả khi Cloudflare đang cho trình duyệt giữ JS và CSS 4 giờ.

- Không cần tự sửa `?v=` trong file HTML, không cần xóa bộ nhớ đệm của Cloudflare.
- CSS/JS nạp lúc chạy cũng có `?v=`: thư viện bản đồ Leaflet (3 file CSS, 2 file JS) chỉ tải khi cuộn gần tới bản đồ, đường dẫn ghi trong `<template id="thu-vien-ban-do">` ở `index.html` để máy chủ gắn mã, `map.js` đọc từ đó. Thêm file JS nào tự nạp CSS/JS khác thì làm giống vậy; `npm test` báo nếu có file tự tạo thẻ `<script>`, `<link>` mà chưa làm.
- Người xem thấy ngay HTML, CSS, JS mới mà không cần khởi động lại máy chủ. Vẫn phải khởi động lại khi sửa file trong `server/`, `.env`, hoặc khi muốn chatbot và Bảng vàng dùng nội dung mới của `index.html` và dữ liệu di tích (máy chủ đọc các phần này lúc khởi động).
- Ảnh và video không được gắn mã. Thay ảnh mà giữ nguyên tên file thì có thể vài giờ sau người xem mới thấy ảnh mới; muốn thấy ngay thì đặt tên file mới rồi sửa đường dẫn.
- Bản mới có sửa cấu trúc bảng (`db/schema.sql`): máy chủ tự cập nhật cơ sở dữ liệu mỗi lần khởi động, không mất dữ liệu; chạy `npm run db:init` cũng được.

## Tìm trên Google

Trang có sẵn những gì Google cần để tìm thấy và hiện trang gọn gàng trên kết quả tìm kiếm:

- Mỗi trang công khai có tiêu đề, mô tả, địa chỉ chuẩn (`canonical`) ở `https://datluaquangtri.com` và thẻ chia sẻ (Open Graph) kèm ảnh 1200 × 630 trong `assets/images/chia-se/`.
- Trang từng di tích (`di-tich.html?id=<mã>`): máy chủ tự ghi tiêu đề, mô tả, ảnh chia sẻ và dữ liệu có cấu trúc (JSON-LD) của đúng di tích đó, lấy từ `assets/data/hanh-trinh/<mã>.json` (`server/seo.js`). Google, Facebook, Zalo thấy tên di tích ngay, không phải chờ JavaScript.
- Trang chủ có JSON-LD `WebSite` để Google hiện tên trang "Đất lửa Quảng Trị" trên kết quả.
- `robots.txt` cho đọc mọi trang trừ `/api/`; `sitemap.xml` liệt kê các trang cần tìm. Biểu tượng trang là tệp riêng (`favicon.ico`, `favicon.svg`), vì Google không hiện biểu tượng viết thẳng trong trang.
- Không lên Google: trang giáo viên, in mã QR, trang chứng nhận `/chung-nhan/…` (có `noindex`) và Bảng vàng (họ tên tải qua `/api/`), để họ tên học sinh không hiện trên Google.
- Tìm trên thanh địa chỉ: `opensearch.xml` cho trình duyệt biết cách tìm trong trang. Đã mở trang một lần thì trên Chrome, Edge gõ `datluaquangtri.com` rồi nhấn Tab để tìm (máy nào chưa có thì bật trong phần cài đặt công cụ tìm kiếm của trình duyệt); Firefox thêm được trang vào danh sách công cụ tìm. Địa chỉ `https://datluaquangtri.com/?q=vịnh mốc` mở mục Tra cứu di tích, lọc sẵn theo từ đã gõ. Google đã bỏ ô tìm trong trang ngay trên kết quả tìm kiếm từ cuối năm 2024, nên phần này chỉ có trên trình duyệt.

Việc cần làm một lần để trang lên Google:

1. Vào [Google Search Console](https://search.google.com/search-console), thêm tài sản kiểu **Miền** (Domain): `datluaquangtri.com`.
2. Xác minh quyền sở hữu bằng bản ghi DNS: tên miền đang dùng Cloudflare nên Search Console có thể tự thêm qua Cloudflare; không thì chép chuỗi `google-site-verification=…` vào Cloudflare → DNS → Add record, kiểu TXT, Name `@`.
3. Mục **Sơ đồ trang web** (Sitemaps): gửi `sitemap.xml`.
4. Mục **Kiểm tra URL**: dán địa chỉ trang chủ, bấm **Yêu cầu lập chỉ mục**; làm thêm với vài trang di tích nếu muốn.

Google thường cần vài ngày đến vài tuần mới hiện trang. [Bing Webmaster Tools](https://www.bing.com/webmasters) nhập được trang từ Search Console.

Đổi tên, khẩu hiệu, hạng di tích hay thêm di tích: chạy `npm run anh-chia-se` để vẽ lại ảnh chia sẻ (thêm di tích thì thêm dòng vào `sitemap.xml`; `npm test` báo nếu thiếu). Đổi tên miền: sửa `SITE_URL` trong `server/seo.js` và thay `https://datluaquangtri.com` trong các trang HTML, `robots.txt`, `sitemap.xml`, `opensearch.xml`. Facebook còn giữ bản xem trước cũ thì dán liên kết vào [Sharing Debugger](https://developers.facebook.com/tools/debug/) rồi bấm Scrape Again.

## Tối ưu bản đồ (giai đoạn 1)

| | Trước | Sau |
| --- | --- | --- |
| `index.html` | 1,58 MB (11 ảnh base64, ranh giới tỉnh 216 KB, mã nhúng) | 65 KB, nén gzip còn 17 KB |
| Ảnh | nhúng trong HTML, tải hết ngay | 10 file WebP 530 KB, chỉ ảnh đầu tải ngay, còn lại tải khi cuộn tới |
| Ranh giới tỉnh | 5.458 điểm, 216 KB | 533 điểm, 12 KB, vẫn giữ đảo Cồn Cỏ và các đảo nhỏ |
| Bản đồ | 8 bản đồ Leaflet, tải từ unpkg/jsdelivr, CSS tải hai lần | 1 bản đồ, Leaflet tự lưu, chỉ tải khi cuộn gần tới |
| Mã trang | chờ Leaflet tải xong mới chạy | chạy ngay (`defer`), không phụ thuộc bản đồ |
| Lighthouse, điện thoại | điểm 55–56, LCP khoảng 10,3 s, tải 2,0 MB | điểm 71–91, LCP 2,7–3,1 s, tải 0,5 MB |

Số Lighthouse đo trên máy, chạy 3 lần mỗi bản. Máy đo có phần mềm diệt virus chèn thêm 189 KB vào mỗi trang, nên con số thật sẽ khác. Khi trang đã lên mạng, nên đo lại bằng [PageSpeed Insights](https://pagespeed.web.dev/) để đưa vào báo cáo KHKT.

### Giao diện bản đồ

Mục `#ban-do` lấy bản đồ làm trung tâm: cột trái là 7 di tích (lọc Bắc/Nam, quốc gia đặc biệt) và các tuyến khám phá; bấm ghim mở thẻ di tích có ảnh, số liệu, mốc lịch sử; dải dưới lọc sự kiện theo giai đoạn và nút "Kể theo thời gian" đi qua từng sự kiện. Nút "Toàn màn hình" phóng cả khung bản đồ ra hết màn hình (tiện khi trình chiếu), bấm "Thu nhỏ" hoặc Esc để về như cũ; iPhone không cho chiếm cả màn hình nên khung chỉ phủ kín cửa sổ trình duyệt, và trên điện thoại bản toàn màn hình ẩn danh sách di tích. Mốc lịch sử, ảnh và tuyến lấy từ `assets/data/hanh-trinh/`, sửa ở đó là bản đồ đổi theo; giai đoạn khai báo ở `PERIODS` đầu `map.js`. Nền bản đồ lấy từ máy chủ Esri nên cần có mạng.

Ảnh Bến phà Gianh (`assets/images/ben-pha-gianh.webp`) lấy từ Báo Thanh Niên, có ghi nguồn; cần xin phép hoặc thay bằng ảnh tự chụp.

Ngoài ra: gom những ghim đè lên nhau bằng Leaflet.markercluster (khớp với mục v0.9 trong báo cáo), nút "Toàn tỉnh" trên bản đồ, dùng `ResizeObserver` thay cho các hẹn giờ, chỉ đường mặc định mở Google Maps (vẽ lộ trình trên trang bằng máy chủ OSRM dùng thử là tùy chọn).

## An toàn và chi phí

- Khóa `ANTHROPIC_API_KEY` chỉ nằm trong biến môi trường của máy chủ, không có trong mã trang hay repo. File `.env` đã nằm trong `.gitignore`.
- Chatbot giới hạn mỗi học sinh (mỗi trình duyệt) 20 câu hỏi / 10 phút và mỗi địa chỉ mạng 600 câu / 10 phút, câu hỏi tối đa 500 ký tự. Claude trả lời tối đa `CLAUDE_DAILY_LIMIT` câu mỗi ngày. Nên đặt thêm [hạn mức chi tiêu hằng tháng](https://platform.claude.com/spending/spend-limits) trong Claude Console.
- Chạy sau Cloudflare: các giới hạn tần suất tính theo IP thật của học sinh (`CF-Connecting-IP`), chỉ tin tiêu đề này khi yêu cầu đúng là đi từ dải IP của Cloudflare (`server/client-ip.js`); ai gọi thẳng máy chủ mà tự ghi tiêu đề ấy thì bị bỏ qua.
- Trang không cho trang khác nhúng vào khung (`X-Frame-Options`, chống lừa bấm nút). Gửi lên dữ liệu hỏng hay quá 64 KB thì máy chủ trả lỗi 400/413 ngắn gọn, không lộ chi tiết.
- Bài kiểm tra không gắn với ai. Họ tên, lớp, trường chỉ gửi lên máy chủ khi học sinh tự bấm ghi tên lên Bảng vàng, và hiện công khai trên bảng; học sinh tự gỡ được, thầy cô ẩn hoặc gỡ được. Nhật ký chatbot dùng mã phiên ngẫu nhiên.
- Đổi `CLAUDE_MODEL=claude-haiku-5-5` nếu chất lượng đủ dùng: giá niêm yết chỉ bằng 1/40 Opus 5.5.

## Kiểm thử

`npm test` kiểm tra:

- Hành trình khám phá lịch sử: dữ liệu bảy di tích đủ phần và đúng dạng, ảnh có thật, manh mối và tuyến trỏ đúng chỗ;
- không gian 3D: mỗi cảnh câu chuyện một chương phim, góc máy và tên địa điểm đúng dạng, thuyết minh khớp MP3 của chặng 01, three.js đủ tệp kèm giấy phép, máy chủ gắn mã phiên bản, cảnh 1972 có xe tăng chạy, pháo, súng cối, súng máy, máy bay, trực thăng, thuyền kèm thẻ tư liệu ghi rõ minh họa, nút Mưa có đủ phần (hạt mưa, mặt nước gợn, tiếng mưa, sấm chớp) và phim luôn chiếu trời khô;
- điểm, sao, dấu ấn, huy hiệu tính đúng; Bảng vàng nhận họ tên, lớp, trường, tự gửi điểm khi điểm tăng, gom đúng lớp và trường, giữ mức cao nhất, thầy cô ẩn và gỡ được, học sinh tự gỡ được (phần máy chủ chạy trên cơ sở dữ liệu tạm, không có PostgreSQL thì bỏ qua);
- ghi tên lúc mất mạng hay máy chủ bận: máy nhớ, tự gửi lại giãn dần, có mạng là gửi, dữ liệu sai thì thôi; một địa chỉ mạng tạo quá 300 tên mới / 10 phút (đổi bằng `BOARD_NEW_NAMES_PER_10_MIN`) bị chặn, tự ghi `CF-Connecting-IP` giả không lách được;
- chứng nhận chia sẻ: mỗi học sinh, mỗi chứng nhận một trang (bấm lại, khác ngày, khác huy hiệu, bấm nhiều lần cùng lúc), liên kết cũ chuyển sang trang mới, không hạ được chứng nhận của bạn khác, gom dữ liệu từ bản trước; liên kết https sau Cloudflare; nén ảnh không chặn máy chủ;
- tiêu đề chống nhúng khung, lỗi 400/413 không lộ chi tiết, nhận đúng IP sau Cloudflare;
- bài kiểm tra: mỗi di tích đủ 30 câu, đề rút ngẫu nhiên 10 câu, không lộ đáp án, chấm đúng điểm;
- đọc 7 di tích và nguồn kiến thức từ `index.html`;
- trang nhẹ, không còn ảnh base64, mọi ảnh và file trang cần đều có trong repo;
- mỗi di tích có nút "Xem trên bản đồ" và tọa độ trong `map.js`, ranh giới tỉnh hợp lệ và bao trọn các ghim;
- máy chủ phục vụ trang, nén gzip, và không lộ `.env`, `server/`, `db/`, `models/`;
- hướng dẫn viên dùng Claude: ưu tiên Claude khi có khóa, dùng lại câu trả lời cũ, giới hạn mỗi ngày, và khi Claude lỗi thì học sinh vẫn có câu trả lời (dùng Claude API giả trên máy, không cần khóa, không tốn tiền);
- AI ngoại tuyến: tìm đúng đoạn tài liệu (kể cả gõ không dấu), hàng chờ, hủy câu hỏi, soạn câu trắc nghiệm (dùng bộ máy giả, không cần tải mô hình).

`npm run chup-anh` chạy thử Hành trình khám phá trên trình duyệt thật (Chrome hoặc Edge, không hiện cửa sổ) với máy chủ và cơ sở dữ liệu tạm (xóa ngay sau khi xong, không đụng dữ liệu thật): chơi xong 3 di tích (có thời gian làm bài), bấm ghi tên Bảng vàng lúc mất mạng rồi có mạng lại (kiểm cơ sở dữ liệu và cột Thời gian hoàn thành), xem và chia sẻ chứng nhận nhiều lần, vào trang giáo viên, xem trên điện thoại. Trên điện thoại còn kiểm nút nổi (lên đầu trang, xuống cuối trang, hướng dẫn viên AI): đang cuộn thì hiện, dừng cuộn 2 giây thì không nút nào che chữ, nút bấm, ô nhập. Ở trang chủ, cuộn tới bản đồ thì thư viện bản đồ tải về kèm `?v=` đúng nội dung file và bản đồ hiện ghim. Mỗi bước chụp một ảnh vào thư mục `anh-kiem-thu/` (không đưa lên GitHub), kèm `ket-qua.txt` ghi bước nào đạt và lỗi JavaScript nếu có. Cần Node 22 trở lên và PostgreSQL trên máy; trình duyệt ở chỗ khác thì đặt biến `CHROME_PATH`.
