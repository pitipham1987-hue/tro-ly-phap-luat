/** Bản 1.5.1: văn bản luật cũ (trước khoảng 2010) thường gõ bằng phông TCVN3 (ABC, .VnTime). Khi bóc chữ từ PDF hoặc Word cũ,
 *  chữ Việt hiện thành ký tự Latin-1, ví dụ "§iÒu" thay cho "Điều". Tệp này nhận ra kiểu chữ đó và đổi sang Unicode. */

// Bảng mã TCVN3 (ABC): byte 0xA1..0xFE -> chữ Việt. Chữ hoa có dấu thanh dùng phông chữ hoa (.VnTimeH) với cùng mã chữ thường,
// nên các mã đó được đổi thành chữ thường (mất kiểu hoa, giữ đúng chữ).
const TCVN3: Record<number, string> = {
  0xa1: 'Ă', 0xa2: 'Â', 0xa3: 'Ê', 0xa4: 'Ô', 0xa5: 'Ơ', 0xa6: 'Ư', 0xa7: 'Đ',
  0xa8: 'ă', 0xa9: 'â', 0xaa: 'ê', 0xab: 'ô', 0xac: 'ơ', 0xad: 'ư', 0xae: 'đ',
  0xb5: 'à', 0xb6: 'ả', 0xb7: 'ã', 0xb8: 'á', 0xb9: 'ạ',
  0xbb: 'ằ', 0xbc: 'ẳ', 0xbd: 'ẵ', 0xbe: 'ắ', 0xc6: 'ặ',
  0xc7: 'ầ', 0xc8: 'ẩ', 0xc9: 'ẫ', 0xca: 'ấ', 0xcb: 'ậ',
  0xcc: 'è', 0xce: 'ẻ', 0xcf: 'ẽ', 0xd0: 'é', 0xd1: 'ẹ',
  0xd2: 'ề', 0xd3: 'ể', 0xd4: 'ễ', 0xd5: 'ế', 0xd6: 'ệ',
  0xd7: 'ì', 0xd8: 'ỉ', 0xdc: 'ĩ', 0xdd: 'í', 0xde: 'ị',
  0xdf: 'ò', 0xe1: 'ỏ', 0xe2: 'õ', 0xe3: 'ó', 0xe4: 'ọ',
  0xe5: 'ồ', 0xe6: 'ổ', 0xe7: 'ỗ', 0xe8: 'ố', 0xe9: 'ộ',
  0xea: 'ờ', 0xeb: 'ở', 0xec: 'ỡ', 0xed: 'ớ', 0xee: 'ợ',
  0xef: 'ù', 0xf1: 'ủ', 0xf2: 'ũ', 0xf3: 'ú', 0xf4: 'ụ',
  0xf5: 'ừ', 0xf6: 'ử', 0xf7: 'ữ', 0xf8: 'ứ', 0xf9: 'ự',
  0xfa: 'ỳ', 0xfb: 'ỷ', 0xfc: 'ỹ', 0xfd: 'ý', 0xfe: 'ỵ',
};

/** Chữ Việt Unicode có dấu (không có trong Latin-1). */
const VN_UNI = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹĂÂĐÊÔƠƯ]/gu;
const TCVN3_HINT = /[§®µ¸¹¶·Ò×ÝÞÐÕÖ¬­ª«©¨]/g;

/** Chữ bóc ra có phải chữ TCVN3 hiện nhầm thành Latin-1 không: có "§iÒu" hoặc nhiều ký tự đặc trưng mà rất ít chữ Việt Unicode. */
export function looksTcvn3(text: string): boolean {
  const s = String(text || '');
  if (!s) return false;
  if (/§iÒu\s*\d/.test(s)) return true;
  const hint = (s.match(TCVN3_HINT) || []).length;
  const uni = (s.match(VN_UNI) || []).length;
  return hint >= 50 && hint > uni * 5;
}

export function tcvn3ToUnicode(text: string): string {
  let out = '';
  for (const ch of String(text || '')) {
    const c = ch.codePointAt(0)!;
    out += c >= 0xa1 && c <= 0xfe && TCVN3[c] ? TCVN3[c] : ch;
  }
  return out;
}

/** Đổi sang Unicode nếu là chữ TCVN3; nếu không thì giữ nguyên. */
export function fixLegacyVn(text: string): { text: string; doi: boolean } {
  return looksTcvn3(text) ? { text: tcvn3ToUnicode(text), doi: true } : { text, doi: false };
}
