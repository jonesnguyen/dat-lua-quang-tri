# Giọng MC thuyết minh 7 di tích

**Trạng thái (18/12/2026):** đã tạo đủ 35 file MP3 bằng Vbee, giọng `c_quangbinh_female_lethuyquangbinh_news_vc` (Lê Thủy, Quảng Bình), tốc độ 0.95. File nằm ở `assets/audio/thuyet-minh/`, danh sách ở `assets/audio/thuyet-minh/index.json`. `web/journey.js` đã sửa để phát MP3, cảnh nào không có file hợp lệ thì quay về giọng trình duyệt.

Đưa lên VPS: chép `web/journey.js` và cả thư mục `assets/audio/thuyet-minh/`. Không cần khóa Vbee trên VPS.

Sửa lời một cảnh trong `assets/data/hanh-trinh/<di-tich>.json` thì cảnh đó tạm dùng giọng trình duyệt; điền `VBEE_APP_ID`, `VBEE_TOKEN` vào `.env` rồi chạy `node scripts/tao-thuyet-minh.js`, lệnh chỉ thu lại cảnh đã đổi.

---


Trang `di-tich.html?id=...` hiện đọc thuyết minh bằng giọng có sẵn của trình duyệt. Bản sửa này phát file MP3 giọng MC thu sẵn cho từng cảnh. Cảnh nào chưa có MP3, hoặc lời đã bị sửa sau khi thu, thì trang tự quay về giọng trình duyệt như cũ, nên trang không bao giờ bị câm.

Có ba cách có MP3, chọn một:

- **Cách A. Vbee qua API**: chạy một lệnh, tạo đủ 35 file.
- **Cách B. Tải tay từ Vbee Studio**: không cần API, tải từng file rồi đặt đúng tên.
- **Cách C. FPT.AI qua API**: miễn phí 100.000 ký tự/tháng, ít giọng hơn.

## Số liệu

- 7 di tích × 5 cảnh = 35 đoạn, tổng **6.363 ký tự**. Đoạn dài nhất 248 ký tự. Lời từng cảnh có trong `assets/audio/thuyet-minh/index.json`.
- 35 file MP3 tổng cộng khoảng 6,5 MB.

Các lệnh dưới đây chạy trong cửa sổ lệnh ở thư mục gốc mã nguồn (cùng chỗ với `package.json`), cần Node.js 20.12 trở lên.

---

## Cách A. Vbee qua API

### 1. Lấy App ID và Token

Trang hồ sơ (studio.vbee.vn/beta/profile) **không** phải chỗ lấy khóa. Làm như sau:

1. Mở https://studio.vbee.vn/apps, chọn **Tích hợp API**.
2. Bấm **Tạo ứng dụng**, đặt tên (ví dụ "Dat lua Quang Tri"), chọn **Hạn dùng** 30 ngày là đủ, bấm **Tạo**.
3. Sao chép **App ID** và **Token** của ứng dụng vừa tạo. **Không** dán vào chat, Zalo, email hay file đưa lên GitHub.

API trừ vào ký tự hoặc credit của tài khoản Vbee. Nếu báo thiếu credit thì cần nạp gói trên Vbee.

### 2. Đặt khóa vào file `.env`

Mở file `.env` (chưa có thì sao chép `.env.example` thành `.env`), thêm:

```
TTS_PROVIDER=vbee
VBEE_APP_ID=dán_app_id
VBEE_TOKEN=dán_token
VBEE_VOICE=
VBEE_SPEED=0.95
```

`.env` đã có trong `.gitignore`. Khóa chỉ dùng lúc tạo MP3 trên máy. Trang web chỉ phát file MP3, nên không phải đặt khóa lên VPS.

### 3. Chọn giọng MC

```
node scripts/tao-thuyet-minh.js --giong
```

Lệnh in ra các giọng tiếng Việt (nam và nữ) kèm **mã giọng** và link nghe thử. Cũng có thể nghe trực tiếp trong Vbee Studio. Chọn giọng ưng ý rồi dán mã vào `VBEE_VOICE=` trong `.env`. `VBEE_SPEED` từ 0.25 đến 1.9: 0.9 đến 0.95 cho nhịp chậm rãi, trang trọng.

### 4. Tạo MP3

```
node scripts/tao-thuyet-minh.js vinh-moc       (làm thử 1 di tích, nghe trước)
node scripts/tao-thuyet-minh.js                (làm phần còn lại)
```

- Đổi giọng hoặc tốc độ: sửa `.env` rồi chạy `node scripts/tao-thuyet-minh.js --lam-lai`.
- Sửa lời một cảnh: chạy lại lệnh không kèm gì, nó chỉ tạo lại cảnh đã đổi.
- Lỗi giữa chừng: chạy lại, các cảnh đã xong được giữ nguyên.

---

## Cách B. Tải tay từ Vbee Studio (không cần API)

1. Trong Vbee Studio, chọn giọng MC, dán lời **từng cảnh** (trường "text" trong `assets/audio/thuyet-minh/index.json`) (mỗi cảnh một file), tải MP3 về.
2. Đặt tên và để đúng chỗ, số là thứ tự cảnh từ 1 đến 5:

```
assets/audio/thuyet-minh/trung-thuan/1.mp3 … 5.mp3
assets/audio/thuyet-minh/ben-pha-gianh/1.mp3 … 5.mp3
assets/audio/thuyet-minh/hang-tam/…
assets/audio/thuyet-minh/duong-truong-son/…
assets/audio/thuyet-minh/thanh-co/…
assets/audio/thuyet-minh/hien-luong/…
assets/audio/thuyet-minh/vinh-moc/…
```

3. Chạy `node scripts/tao-thuyet-minh.js --tu-file`. Lệnh không gọi API, chỉ ghi danh sách file cho trang. Cảnh nào chưa có file thì trang vẫn dùng giọng trình duyệt, nên có thể làm dần từng di tích, mỗi lần thêm file thì chạy lại lệnh này.

Lưu ý: dán **đúng nguyên văn** lời đó. Sau này nếu sửa lời trong file dữ liệu, cảnh đó sẽ quay về giọng trình duyệt cho tới khi thu lại và chạy lại lệnh.

---

## Cách C. FPT.AI qua API

1. Tạo khóa ở https://console.fpt.ai (dịch vụ Text to Speech). Gói miễn phí 100.000 ký tự/tháng, đủ làm cả 7 di tích khoảng 15 lần ([bảng giá](https://docs.fpt.ai/docs/en/speech/documentation/tts-pricing)).
2. Thêm vào `.env`:

```
TTS_PROVIDER=fpt
FPT_API_KEY=dán_khóa
FPT_VOICE=leminh
FPT_SPEED=-1
```

Giọng: `leminh` (nam miền Bắc), `giahuy` (nam miền Trung), `banmai`, `thuminh` (nữ miền Bắc), `myan` (nữ miền Trung), `lannhi`, `linhsan` (nữ miền Nam). Tốc độ từ -3 đến 3.

3. Chạy các lệnh như bước 4 của Cách A.

---

## Kiểm tra rồi đưa lên mạng

1. Chạy trang trên máy, mở `di-tich.html?id=vinh-moc`, bấm **▶ Nghe thuyết minh**, nghe hết 5 cảnh.
2. Khi ưng, đưa lên máy chủ: `web/journey.js` và cả thư mục `assets/audio/thuyet-minh/` (gồm `index.json`). Không đưa file `.env`.
