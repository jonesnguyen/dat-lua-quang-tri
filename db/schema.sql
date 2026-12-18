-- Cơ sở dữ liệu cho trang Đất lửa Quảng Trị (PostgreSQL 14+)
-- Chạy lại nhiều lần vẫn an toàn (IF NOT EXISTS).

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()

-- 7 di tích trên trang
CREATE TABLE IF NOT EXISTS monuments (
  id          TEXT PRIMARY KEY,               -- trùng id mục trên trang, vd 'thanh-co'
  name        TEXT NOT NULL,
  region      TEXT NOT NULL CHECK (region IN ('bac', 'nam')),
  sort_order  INT  NOT NULL DEFAULT 0
);

-- Ngân hàng câu hỏi trắc nghiệm (mcq). Trang không còn phần tự luận: loại 'essay' và các cột tự luận
-- ở bảng này, attempts và attempt_answers chỉ để cơ sở dữ liệu cũ không mất gì, mã không dùng tới.
CREATE TABLE IF NOT EXISTS questions (
  id                SERIAL PRIMARY KEY,
  monument_id       TEXT REFERENCES monuments(id) ON DELETE SET NULL,
  kind              TEXT NOT NULL CHECK (kind IN ('mcq', 'essay')),
  prompt            TEXT NOT NULL,
  choices           JSONB,                    -- mcq: mảng 4 chuỗi
  answer_index      INT,                      -- mcq: 0..3, KHÔNG bao giờ gửi xuống trình duyệt trước khi nộp bài
  explanation       TEXT,                     -- giải thích hiện sau khi chấm
  reference_answer  TEXT,                     -- essay, không còn dùng
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'archived')),
  source            TEXT NOT NULL DEFAULT 'teacher' CHECK (source IN ('site', 'ai', 'teacher')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mcq_shape CHECK (
    kind <> 'mcq' OR (jsonb_typeof(choices) = 'array' AND jsonb_array_length(choices) BETWEEN 2 AND 6
                      AND answer_index >= 0 AND answer_index < jsonb_array_length(choices))
  ),
  UNIQUE (monument_id, kind, prompt)
);
-- Mã câu trong db/cau-hoi-kiem-tra/*.json: nhờ có mã, thầy cô sửa lời câu hỏi rồi nạp lại cũng không sinh câu trùng.
ALTER TABLE questions ADD COLUMN IF NOT EXISTS seed_key TEXT UNIQUE;
CREATE INDEX IF NOT EXISTS questions_pick_idx ON questions (status, kind, monument_id);

-- Lớp học có mã lớp: bản cũ dùng cho Bảng vàng và bài kiểm tra; nay không còn dùng, chỉ giữ để không mất dữ liệu cũ.
CREATE TABLE IF NOT EXISTS classes (
  code        TEXT PRIMARY KEY CHECK (code ~ '^[A-Za-z0-9_-]{2,20}$'),
  name        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Mỗi lượt làm bài. Bài kiểm tra không hỏi lớp và số thứ tự; class_code, student_no chỉ còn để giữ dữ liệu cũ.
CREATE TABLE IF NOT EXISTS attempts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_code    TEXT REFERENCES classes(code) ON DELETE SET NULL,
  student_no    INT CHECK (student_no BETWEEN 1 AND 99),
  monument_id   TEXT REFERENCES monuments(id) ON DELETE SET NULL,  -- NULL = đề tổng hợp
  question_ids  INT[] NOT NULL,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at  TIMESTAMPTZ,
  mcq_correct   INT,
  mcq_total     INT,
  essay_score   INT,       -- không còn dùng
  essay_max     INT,       -- không còn dùng
  score10       NUMERIC(4,2)  -- quy về thang 10
);
CREATE INDEX IF NOT EXISTS attempts_class_idx ON attempts (class_code, submitted_at DESC);

-- Câu trả lời từng câu
CREATE TABLE IF NOT EXISTS attempt_answers (
  attempt_id     UUID NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id    INT  NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  choice_index   INT,
  essay_text     TEXT,        -- từ dòng này, trừ is_correct, là cột của phần tự luận cũ, không còn dùng
  is_correct     BOOLEAN,
  ai_scores      JSONB,
  ai_total       INT,
  ai_feedback    TEXT,
  grading_status TEXT NOT NULL DEFAULT 'none' CHECK (grading_status IN ('none', 'ai', 'pending', 'teacher')),
  teacher_score  INT CHECK (teacher_score BETWEEN 0 AND 8),
  PRIMARY KEY (attempt_id, question_id)
);

-- Bảng vàng tuổi trẻ Quảng Trị: học sinh tự ghi họ tên, lớp, trường (hiện công khai trên bảng); điểm, sao, số dấu ấn
-- "Hành trình khám phá lịch sử" do máy học sinh tự gửi lên. Điểm tính trên máy học sinh nên chỉ để khích lệ, không dùng chấm điểm.
-- token_hash: băm SHA-256 của chuỗi ngẫu nhiên lưu trên máy học sinh; chỉ máy đó cập nhật hay tự gỡ được tên mình.
-- class_key, school_key: lớp, trường viết gọn (bỏ dấu, chữ thường, bỏ chữ "Lớp", "Trường") để gom "lớp 10a1" với "10A1".
-- hidden: thầy cô tạm ẩn (hoặc tên có từ tục, tự ẩn chờ xem). removed: thầy cô đã gỡ; họ tên, lớp, trường, điểm đã xóa,
-- máy đó không tự ghi lại được nữa cho tới khi học sinh bấm ghi tên lần nữa.
CREATE TABLE IF NOT EXISTS honor_board (
  id          SERIAL PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  class_name  TEXT NOT NULL,
  school      TEXT NOT NULL,
  class_key   TEXT NOT NULL,
  school_key  TEXT NOT NULL,
  points      INT  NOT NULL DEFAULT 0 CHECK (points >= 0),
  stars       INT  NOT NULL DEFAULT 0 CHECK (stars >= 0),
  stamps      INT  NOT NULL DEFAULT 0 CHECK (stamps >= 0),   -- số Dấu ấn lịch sử
  hidden      BOOLEAN NOT NULL DEFAULT false,
  removed     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()   -- lúc đạt mức điểm (và thời gian làm bài) này
);
-- Thời gian làm bài (giây) để đạt số điểm này: cộng các cấp thử thách có điểm, mỗi cấp lấy lần điểm cao nhất (web/journey-store.js).
-- NULL: chưa đo (máy học sinh chơi từ bản cũ). Xếp hạng: điểm cao trước; bằng điểm thì ai làm nhanh hơn trước;
-- chưa đo thì đứng sau; vẫn bằng thì ai đạt trước.
ALTER TABLE honor_board ADD COLUMN IF NOT EXISTS seconds INT CHECK (seconds >= 0);
DROP INDEX IF EXISTS honor_board_rank_idx;
CREATE INDEX IF NOT EXISTS honor_board_order_idx ON honor_board (points DESC, seconds, updated_at) WHERE NOT hidden AND NOT removed;

-- Bảng vàng bản cũ (mã lớp + số thứ tự): bỏ đi nếu chưa có ai ghi điểm; đã có điểm thì giữ nguyên để thầy cô tự quyết.
-- Hai lệnh IF lồng nhau: PL/pgSQL chỉ đọc câu SELECT khi chạy tới, nên máy chưa từng có bảng cũ không báo lỗi.
DO $$
BEGIN
  IF to_regclass('leaderboard') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM leaderboard) THEN
      DROP TABLE leaderboard;
    END IF;
  END IF;
END $$;

-- Chứng nhận học sinh tự bấm chia sẻ lên Facebook: mỗi dòng là một trang công khai /chung-nhan/<slug>.
-- Câu chữ và ảnh do máy chủ soạn, vẽ từ các cột này.
-- Mỗi học sinh, mỗi chứng nhận chỉ có một trang đang dùng: bấm chia sẻ lại (hôm khác, huy hiệu đã lên…) thì dùng lại trang ấy.
-- Có thêm dấu ấn, hay sửa cách viết họ tên, lớp, trường thì tạo trang mới thay trang cũ: dòng cũ ghi replaced_by = mã dòng mới,
-- liên kết cũ tự chuyển sang trang mới, ảnh cũ vẫn giữ cho bài đã đăng trên Facebook.
-- Thầy cô gỡ thì xóa họ tên, lớp, trường ở mọi bản của chứng nhận ấy, giữ dòng trống để học sinh đó không tạo lại được.
CREATE TABLE IF NOT EXISTS shared_certificates (
  id            SERIAL PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL,                   -- site, route, stamps (Dấu ấn), badge (Huy hiệu), board (Bảng vàng)
  target        TEXT NOT NULL,                   -- mã di tích, mã tuyến, "dau-an", bậc huy hiệu 1–3, "bang-vang"
  name          TEXT NOT NULL,
  class_name    TEXT NOT NULL,
  school        TEXT NOT NULL,
  badge         TEXT NOT NULL,
  done_on       DATE NOT NULL,
  removed       BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Thêm cho chứng nhận Dấu ấn, Huy hiệu, Bảng vàng (chạy lại trên máy đã có bảng cũng được)
ALTER TABLE shared_certificates ADD COLUMN IF NOT EXISTS sites TEXT NOT NULL DEFAULT '';  -- mã di tích đã ghi dấu ấn, cách nhau dấu phẩy
ALTER TABLE shared_certificates ADD COLUMN IF NOT EXISTS rank INT;                       -- hạng trên Bảng vàng lúc chia sẻ
ALTER TABLE shared_certificates ADD COLUMN IF NOT EXISTS total INT;
-- identity_key: băm loại chứng nhận, mã chứng nhận, họ tên (chữ thường), lớp và trường viết gọn (như Bảng vàng);
-- chứng nhận Bảng vàng thì băm chuỗi của máy đã ghi tên. Bản trước gom theo toàn bộ nội dung (content_hash) nên khác ngày,
-- khác huy hiệu, viết hoa khác… là thêm một trang trùng; dòng cũ được gom khi máy chủ khởi động hoặc chạy npm run db:init.
ALTER TABLE shared_certificates ADD COLUMN IF NOT EXISTS identity_key TEXT;
ALTER TABLE shared_certificates ADD COLUMN IF NOT EXISTS replaced_by INT;   -- NULL: bản đang dùng
ALTER TABLE shared_certificates DROP COLUMN IF EXISTS content_hash;
CREATE UNIQUE INDEX IF NOT EXISTS shared_certificates_live_idx ON shared_certificates (identity_key) WHERE replaced_by IS NULL;
CREATE INDEX IF NOT EXISTS shared_certificates_identity_idx ON shared_certificates (identity_key);
ALTER TABLE shared_certificates DROP CONSTRAINT IF EXISTS shared_certificates_kind_check;
ALTER TABLE shared_certificates ADD CONSTRAINT shared_certificates_kind_check CHECK (kind IN ('site', 'route', 'stamps', 'badge', 'board'));

-- Nhật ký chatbot (ẩn danh) để thống kê cho báo cáo KHKT
CREATE TABLE IF NOT EXISTS chat_logs (
  id                 BIGSERIAL PRIMARY KEY,
  session_id         TEXT NOT NULL,           -- chuỗi ngẫu nhiên do trình duyệt tạo, không gắn danh tính
  monument_id        TEXT REFERENCES monuments(id) ON DELETE SET NULL,
  question           TEXT NOT NULL,
  answer             TEXT,
  model              TEXT,
  status             TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'refusal', 'error')),
  input_tokens       INT,
  output_tokens      INT,
  cache_read_tokens  INT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_logs_time_idx ON chat_logs (created_at DESC);
