import net from "node:net";

// Trang chạy sau Cloudflare: yêu cầu đi Cloudflare → nginx/Apache → máy chủ Node. Khi đó địa chỉ "gần nhất" mà máy chủ thấy
// là IP của Cloudflare, dùng chung cho rất nhiều học sinh; giới hạn tần suất theo IP ấy sẽ chặn nhầm cả vùng.
// Cloudflare luôn ghi IP thật của người xem vào CF-Connecting-IP (người xem không tự đặt được khi đi qua Cloudflare).
// Chỉ tin tiêu đề này khi yêu cầu đúng là từ Cloudflare đi vào: ai gọi thẳng máy chủ mà tự ghi CF-Connecting-IP thì bị bỏ qua.

// Dải IP Cloudflare công bố tại https://www.cloudflare.com/ips/ (đối chiếu ngày 18/12/2026). Cloudflare đổi thì cập nhật ở đây.
const CLOUDFLARE = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
  "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
];
const ranges = new net.BlockList();
for (const cidr of CLOUDFLARE) {
  const [addr, bits] = cidr.split("/");
  ranges.addSubnet(addr, Number(bits), net.isIPv6(addr) ? "ipv6" : "ipv4");
}

const plain = (ip) => String(ip || "").replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, "");

/** Địa chỉ này thuộc Cloudflare? (nhận cả dạng IPv4 viết trong IPv6, "::ffff:1.2.3.4") */
export function isCloudflare(ip) {
  const a = plain(ip);
  const v = net.isIP(a);
  return v ? ranges.check(a, v === 6 ? "ipv6" : "ipv4") : false;
}

/**
 * Đặt req.ip thành IP thật của người xem khi yêu cầu đi qua Cloudflare. req.ip mà Express tính (theo TRUST_PROXY) là địa chỉ
 * ngay trước proxy của mình; địa chỉ ấy thuộc Cloudflare thì lấy CF-Connecting-IP. Các bộ giới hạn tần suất đọc req.ip.
 */
export function useRealClientIp(req, _res, next) {
  const real = plain(req.get("cf-connecting-ip"));
  if (real && net.isIP(real) && isCloudflare(req.ip)) {
    Object.defineProperty(req, "ip", { value: real, configurable: true, enumerable: true, writable: true });
  }
  next();
}
