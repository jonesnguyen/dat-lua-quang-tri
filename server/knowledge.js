// Nguồn kiến thức của chatbot: văn bản trang triển lãm, chỉ mục tìm kiếm và bộ câu trả lời soạn sẵn.
// Đọc một lần rồi giữ trong bộ nhớ; trang giáo viên có nút nạp lại sau khi sửa nội dung.
import { ROOT, readIndexHtml, extractKnowledge, readExtraKnowledge } from "./site.js";
import { buildIndex } from "./retrieval.js";
import { answersPath, readAnswers, buildAnswerIndex } from "./answers.js";

let text = null;
let index = null;
let answers = null;

export function getKnowledge() {
  text ??= extractKnowledge(readIndexHtml()) + readExtraKnowledge();
  return text;
}

export function getIndex() {
  index ??= buildIndex(getKnowledge());
  return index;
}

/** Bộ câu trả lời soạn sẵn. Soạn sai cú pháp thì báo ở cửa sổ máy chủ, chatbot vẫn chạy (chỉ là không có câu soạn sẵn). */
export function getAnswerIndex() {
  if (!answers) {
    let list = [];
    try {
      list = readAnswers(answersPath(ROOT));
    } catch (err) {
      console.error("Bỏ qua câu trả lời soạn sẵn:", err.message);
    }
    answers = { list, index: buildAnswerIndex(list, getKnowledge()) };
  }
  return answers;
}

export function sectionTitle(id) {
  return getIndex().sections.find((s) => s.id === id)?.title ?? null;
}

const listeners = new Set();
/** Gọi fn mỗi khi nội dung được nạp lại (để xóa bộ nhớ đệm câu trả lời). */
export function onReload(fn) {
  listeners.add(fn);
}

export function reloadKnowledge() {
  text = null;
  index = null;
  answers = null;
  for (const fn of listeners) fn();
  return getKnowledge().length;
}
