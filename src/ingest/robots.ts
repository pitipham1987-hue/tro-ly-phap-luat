// Bộ đọc robots.txt tối giản (User-agent, Allow, Disallow, ký tự * và $).
interface Group { agents: string[]; rules: { allow: boolean; path: string }[] }

export class Robots {
  private constructor(private groups: Group[], private note = '') {}
  static allowAll() { return new Robots([], 'không có robots.txt: cho phép'); }
  static disallowAll(note: string) { return new Robots([{ agents: ['*'], rules: [{ allow: false, path: '/' }] }], note); }

  static parse(txt: string): Robots {
    const groups: Group[] = [];
    let cur: Group | null = null;
    let lastWasAgent = false;
    for (const rawLine of String(txt).split(/\r?\n/)) {
      const line = rawLine.replace(/#.*/, '').trim();
      const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
      if (!m) continue;
      const key = m[1].toLowerCase(); const val = m[2].trim();
      if (key === 'user-agent') {
        if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
        cur.agents.push(val.toLowerCase());
        lastWasAgent = true;
      } else if ((key === 'allow' || key === 'disallow') && cur) {
        lastWasAgent = false;
        if (key === 'disallow' && val === '') continue;
        cur.rules.push({ allow: key === 'allow', path: val });
      } else lastWasAgent = false;
    }
    return new Robots(groups);
  }

  summary() {
    if (this.note) return this.note;
    const star = this.groups.find((g) => g.agents.includes('*'));
    return star ? star.rules.map((r) => `${r.allow ? 'Allow' : 'Disallow'} ${r.path}`).join('; ') || 'cho phép tất cả' : 'không có nhóm *: cho phép';
  }

  allowed(userAgent: string, path: string): boolean {
    const ua = userAgent.toLowerCase();
    const g = this.groups.find((x) => x.agents.some((a) => a !== '*' && ua.includes(a))) || this.groups.find((x) => x.agents.includes('*'));
    if (!g) return true;
    let best: { allow: boolean; len: number } | null = null;
    for (const r of g.rules) {
      const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'), 'i');
      if (re.test(path) && (!best || r.path.length > best.len || (r.path.length === best.len && r.allow))) best = { allow: r.allow, len: r.path.length };
    }
    return best ? best.allow : true;
  }
}
