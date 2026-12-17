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

-- Lớp học, dùng cho Bảng vàng (giáo viên tạo mã lớp, học sinh nhập mã + số thứ tự; không lưu họ tên)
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

-- Bảng vàng tuổi trẻ Quảng Trị: điểm "Hành trình khám phá lịch sử" do học sinh tự bấm gửi (mã lớp + số thứ tự, không có họ tên).
-- Điểm tính trên máy học sinh nên chỉ để khích lệ, không dùng chấm điểm. hidden: thầy cô tạm ẩn khỏi bảng.
CREATE TABLE IF NOT EXISTS leaderboard (
  class_code  TEXT NOT NULL REFERENCES classes(code) ON DELETE CASCADE,
  student_no  INT  NOT NULL CHECK (student_no BETWEEN 1 AND 99),
  points      INT  NOT NULL CHECK (points > 0),
  stars       INT  NOT NULL CHECK (stars >= 0),
  stamps      INT  NOT NULL CHECK (stamps >= 0),   -- số Dấu ấn lịch sử
  hidden      BOOLEAN NOT NULL DEFAULT false,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),  -- lúc đạt mức điểm này; bằng điểm thì ai đạt trước xếp trên
  PRIMARY KEY (class_code, student_no)
);
CREATE INDEX IF NOT EXISTS leaderboard_rank_idx ON leaderboard (points DESC, stars DESC, updated_at);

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
