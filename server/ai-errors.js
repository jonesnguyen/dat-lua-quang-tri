/** AI chưa bật hoặc chưa dùng được (thiếu khóa API, thiếu tệp mô hình, chưa cài thư viện…). */
export class AiUnavailableError extends Error {}

/** AI ngoại tuyến đang xếp hàng quá nhiều yêu cầu. */
export class AiBusyError extends Error {}
