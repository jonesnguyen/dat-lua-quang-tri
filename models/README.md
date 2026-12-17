# Mô hình AI ngoại tuyến

Đặt tệp mô hình `.gguf` vào thư mục này để bật chatbot mà không cần khóa API. Tệp nặng hàng GB nên không đưa lên GitHub.

- Tải mô hình mặc định (Gemma 4 E4B, 4,6 GB): `npm run ai:model`
- Tải mô hình nhẹ cho máy yếu (Qwen2.5 1.5B, 1,1 GB): `npm run ai:model -- nhe`
- Kiểm tra tệp có bị hỏng không: `npm run ai:model -- kiem-tra`

Có nhiều tệp thì máy chủ dùng tệp đầu tiên theo tên; muốn chọn tệp khác, đặt `LOCAL_MODEL_PATH=models/ten-tep.gguf` trong `.env`.
Xem thêm mục "AI ngoại tuyến" trong README.md ở thư mục gốc.
