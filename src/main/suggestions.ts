// 4 câu hỏi gợi ý (2 dân sự, 2 hình sự) dựng từ dữ liệu đã có và đã kiểm tra là trả lời được.
import { buildAnswer } from '../agent/agent';
import type { Retrievers } from '../retrieval/retrievers';
import type { Db } from './db';

export function topicOf(ten: string, tomTat: string): string {
  let t = (ten || '').replace(/^Án lệ số\s*\S+\s*/i, '').replace(/^Về\s+(việc|vụ án|vụ việc)\s*/i, '').replace(/^["“]|["”]$/g, '').trim();
  if (t.length < 8) t = (tomTat || '').split(/[.;:]/)[0];
  const words = t.split(/\s+/).slice(0, 14).join(' ');
  return words.replace(/[,;:.]+$/, '');
}

export function buildSuggestions(db: Db, rt: Retrievers) {
  const out: { nhom: string; cau_hoi: string; pham_vi: string }[] = [];
  for (const nhom of ['dan_su', 'hinh_su'] as const) {
    const rows = db.all(`SELECT id, ten, tom_tat FROM vu_an WHERE nhom=? ORDER BY (noi_dung_an_le!='' OR nhan_dinh!='') DESC, loai_ban_ghi='an_le' DESC, id LIMIT 30`, [nhom]);
    let n = 0;
    for (const r of rows) {
      if (n >= 2) break;
      const topic = topicOf(r.ten, r.tom_tat);
      if (!topic || topic.length < 6) continue;
      const q = nhom === 'hinh_su' ? `Kinh nghiệm xét xử ${topic.charAt(0).toLowerCase() + topic.slice(1)}?` : `Tòa án xử lý thế nào khi ${topic.charAt(0).toLowerCase() + topic.slice(1)}?`;
      const a = buildAnswer(rt, q, nhom);
      if (a.found && a.kinh_nghiem.length && a.vu_an.some((v) => v.id === r.id)) { out.push({ nhom: nhom === 'dan_su' ? 'Dân sự' : 'Hình sự', cau_hoi: q, pham_vi: nhom }); n++; }
    }
  }
  return out;
}
