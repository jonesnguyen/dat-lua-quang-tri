// Nạp 7 di tích, 70 câu hỏi ôn tập (tự luận) lấy thẳng từ index.html
// và ngân hàng câu hỏi của bài kiểm tra (30 câu trắc nghiệm mỗi di tích, dùng được ngay): npm run db:seed
// Câu trắc nghiệm mới thêm vào Hành trình khám phá lịch sử được nạp ở dạng bản nháp, chờ giáo viên duyệt.
// Chạy lại nhiều lần không bị trùng.
import { pool, withTransaction } from "../server/db.js";
import { readIndexHtml, extractMonuments, extractReviewQuestions, readJourneyQuestions, readTestQuestions, isMainModule } from "../server/site.js";

export async function seed() {
  const html = readIndexHtml();
  const monuments = extractMonuments(html);
  const questions = extractReviewQuestions(html);
  const bank = readTestQuestions();
  const inBank = new Set(bank.map((q) => `${q.monument_id}|${q.prompt}`));
  const journey = readJourneyQuestions().filter((q) => !inBank.has(`${q.monument_id}|${q.prompt}`));
  let bankAdded = 0;
  let added = 0;
  let drafts = 0;
  await withTransaction(async (db) => {
    for (const m of monuments) {
      await db.query(
        `INSERT INTO monuments (id, name, region, sort_order) VALUES ($1,$2,$3,$4)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, region = EXCLUDED.region, sort_order = EXCLUDED.sort_order`,
        [m.id, m.name, m.region, m.sort_order],
      );
    }
    for (const q of questions) {
      const r = await db.query(
        `INSERT INTO questions (monument_id, kind, prompt, status, source)
         VALUES ($1, 'essay', $2, 'approved', 'site')
         ON CONFLICT (monument_id, kind, prompt) DO NOTHING`,
        [q.monument_id, q.prompt],
      );
      added += r.rowCount;
    }
    // Câu của bài kiểm tra. Cơ sở dữ liệu nạp từ trước có sẵn 9 câu mỗi di tích ở dạng nháp 3 lựa chọn, trùng lời với câu ở đây:
    // câu chưa ai đụng tới thì thay bằng bản 4 lựa chọn và cho dùng; câu thầy cô đã duyệt, sửa hoặc ẩn thì giữ nguyên, chỉ gắn mã.
    const rows = [JSON.stringify(bank)];
    const from = `jsonb_to_recordset($1::jsonb)
      AS b(seed_key text, monument_id text, prompt text, choices jsonb, answer_index int, explanation text)`;
    const same = `q.seed_key IS NULL AND q.source = 'site' AND q.kind = 'mcq' AND q.monument_id = b.monument_id AND q.prompt = b.prompt
      AND NOT EXISTS (SELECT 1 FROM questions x WHERE x.seed_key = b.seed_key)`;
    const upgraded = await db.query(
      `UPDATE questions q
          SET seed_key = b.seed_key, choices = b.choices, answer_index = b.answer_index, explanation = b.explanation,
              status = 'approved', updated_at = now()
         FROM ${from} WHERE ${same} AND q.status = 'draft' AND q.updated_at = q.created_at`, rows);
    await db.query(`UPDATE questions q SET seed_key = b.seed_key FROM ${from} WHERE ${same}`, rows);
    const inserted = await db.query(
      `INSERT INTO questions (seed_key, monument_id, kind, prompt, choices, answer_index, explanation, status, source)
       SELECT b.seed_key, b.monument_id, 'mcq', b.prompt, b.choices, b.answer_index, b.explanation, 'approved', 'site' FROM ${from}
       ON CONFLICT DO NOTHING`, rows);
    bankAdded = upgraded.rowCount + inserted.rowCount;
    for (const q of journey) {
      const r = await db.query(
        `INSERT INTO questions (monument_id, kind, prompt, choices, answer_index, explanation, status, source)
         VALUES ($1, 'mcq', $2, $3, $4, $5, 'draft', 'site')
         ON CONFLICT (monument_id, kind, prompt) DO NOTHING`,
        [q.monument_id, q.prompt, JSON.stringify(q.choices), q.answer_index, q.explanation],
      );
      drafts += r.rowCount;
    }
  });
  return { monuments: monuments.length, questions: questions.length, added, bank: bank.length, bankAdded, journey: journey.length, drafts };
}

if (isMainModule(import.meta.url)) {
  try {
    const r = await seed();
    console.log(`Di tích: ${r.monuments}. Câu hỏi ôn tập trên trang: ${r.questions}, thêm mới: ${r.added}.`);
    console.log(`Câu trắc nghiệm của bài kiểm tra: ${r.bank}, thêm mới: ${r.bankAdded}.`);
    if (r.journey) console.log(`Câu của hành trình chưa có trong bài kiểm tra: ${r.journey}, thêm bản nháp chờ duyệt: ${r.drafts}.`);
  } catch (err) {
    console.error("Lỗi nạp dữ liệu:", err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
