// Bộ tải trang lịch sự: tuân thủ robots.txt, chờ tối thiểu 2 giây giữa 2 request cùng nguồn,
// User-Agent có tên ứng dụng, không dùng proxy, không vượt CAPTCHA, không đăng nhập.
import { Robots } from './robots';

export const USER_AGENT = 'TroLyPhapLuat/1.0 (ung dung tra cuu phap luat; tuan thu robots.txt)';
export const MIN_DELAY_MS = 2000;

export class OfflineError extends Error { constructor(m: string) { super(m); this.name = 'OfflineError'; } }
export class BlockedError extends Error { constructor(m: string) { super(m); this.name = 'BlockedError'; } }

const CAPTCHA_HINTS = /captcha|recaptcha|hcaptcha|cf-challenge|verify you are human|xác minh bạn không phải|you have been blocked|access denied/i;

export interface FetchResult { url: string; status: number; text: string; contentType: string; bytes?: Uint8Array }
const BINARY_CT = /application\/(?:pdf|octet-stream|msword|vnd\.|zip|rtf)|text\/rtf/i;

export class PoliteFetcher {
  private last = new Map<string, number>();
  private robots = new Map<string, Robots>();
  constructor(private opts: { timeoutMs?: number; delayMs?: number; log?: (m: string) => void; sleep?: (ms: number) => Promise<void>; fetchImpl?: typeof fetch; now?: () => number } = {}) {}
  private now() { return this.opts.now ? this.opts.now() : Date.now(); }

  private get delay() { return Math.max(MIN_DELAY_MS, this.opts.delayMs ?? MIN_DELAY_MS); }
  private sleep(ms: number) { return this.opts.sleep ? this.opts.sleep(ms) : new Promise<void>((r) => setTimeout(r, ms)); }

  private async wait(host: string) {
    const prev = this.last.get(host);
    if (prev !== undefined) {
      const gap = this.now() - prev;
      if (gap < this.delay) await this.sleep(this.delay - gap);
    }
    this.last.set(host, this.now());
  }

  private async raw(url: string, form?: Record<string, string>): Promise<FetchResult> {
    const host = new URL(url).host;
    await this.wait(host);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 90000);
    try {
      const res = await (this.opts.fetchImpl || fetch)(url, {
        headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'vi-VN,vi;q=0.9', Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,application/pdf;q=0.8,*/*;q=0.5',
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
        ...(form ? { method: 'POST', body: new URLSearchParams(form).toString() } : {}),
        redirect: 'follow',
        signal: ctrl.signal,
      });
      const bytes = new Uint8Array(await res.arrayBuffer());
      this.last.set(host, this.now()); // tính giãn cách từ lúc nhận xong phản hồi
      const contentType = res.headers.get('content-type') || '';
      const binary = BINARY_CT.test(contentType) || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46);
      const text = binary ? '' : new TextDecoder('utf-8').decode(bytes);
      return { url: res.url || url, status: res.status, text, contentType, bytes: binary ? bytes : undefined };
    } catch (e: any) {
      const code = e?.cause?.code || e?.code || '';
      if (e?.name === 'AbortError' || /aborted/i.test(String(e?.message))) throw new Error(`Quá thời gian chờ ${url}`);
      if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_ADDRESS_UNREACHABLE/.test(code + ' ' + e?.message)) {
        throw new OfflineError(`Không kết nối được ${host} (${code || e?.name || 'timeout'})`);
      }
      const why = [e?.message, e?.cause?.code, e?.cause?.message].filter(Boolean).join(' | ');
      throw new Error(`Tải ${url} thất bại: ${why}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async robotsFor(url: string): Promise<Robots> {
    const u = new URL(url);
    const key = u.origin;
    let r = this.robots.get(key);
    if (r) return r;
    const res = await this.raw(`${key}/robots.txt`);
    if (res.status >= 400 && res.status < 500) r = Robots.allowAll();
    else if (res.status >= 500) r = Robots.disallowAll(`robots.txt trả lỗi ${res.status}`);
    else if (/<html/i.test(res.text.slice(0, 500))) r = Robots.allowAll(); // trang lỗi dạng HTML: không có robots.txt
    else r = Robots.parse(res.text);
    this.robots.set(key, r);
    this.opts.log?.(`robots.txt ${key}: ${r.summary()}`);
    return r;
  }

  async get(url: string): Promise<FetchResult> { return this.request(url); }

  /** Gửi biểu mẫu tìm kiếm công khai của trang (không đăng nhập), cùng quy tắc robots.txt và giãn cách. */
  async post(url: string, form: Record<string, string>): Promise<FetchResult> { return this.request(url, form); }

  private async request(url: string, form?: Record<string, string>): Promise<FetchResult> {
    const robots = await this.robotsFor(url);
    const u = new URL(url);
    if (!robots.allowed(USER_AGENT, u.pathname + u.search)) throw new BlockedError(`robots.txt không cho phép: ${url}`);
    const res = await this.raw(url, form);
    if (res.status === 403 || res.status === 429 || (res.status < 400 && CAPTCHA_HINTS.test(res.text.slice(0, 4000)) && res.text.length < 20000)) {
      throw new BlockedError(`Nguồn chặn truy cập hoặc yêu cầu CAPTCHA (${res.status}): ${url}`);
    }
    if (res.status >= 400) throw new Error(`HTTP ${res.status}: ${url}`);
    return res;
  }
}
