import { randomBytes } from "node:crypto";
export type CalEvent = { id: string; uid: string; title: string; start: string; end: string; allDay: boolean; location: string; description: string; source: string; importedAt: string };
type Data = { schemaVersion: 1; revision: number; events: CalEvent[] };
export class CalError extends Error { code: "invalid" | "not_found" | "limit"; constructor(code: CalError["code"], msg: string) { super(msg); this.code = code; this.name = "CalError"; } }
const pad = (n: number) => String(n).padStart(2, "0");
export function dayString(d: Date) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function clean(v: unknown, max: number) { return typeof v === "string" ? Array.from(v.trim()).slice(0, max).join("") : ""; }
function newId() { return "ev_" + randomBytes(6).toString("hex"); }
function unescape(v: string) { return v.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\"); }
function parseIcsDate(raw: string, params: string): { iso: string; allDay: boolean } | null {
  const v = raw.trim(); let m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v); if (!m) return null;
  const [, y, mo, d, hh, mi, ss, z] = m; const year = +y, month = +mo, day = +d;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day, hh ? +hh : 0, mi ? +mi : 0, ss ? +ss : 0, 0); if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  if (!hh) return { iso: `${y}-${mo}-${d}`, allDay: true };
  if (z) return { iso: new Date(Date.UTC(year, month - 1, day, +hh, +mi, +ss)).toISOString(), allDay: false };
  // TZID 不解析时区库，按本机时区理解
  return { iso: date.toISOString(), allDay: false };
}
function parseDay(s: string) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).getTime(); }
export function eventMs(e: CalEvent, edge: "start" | "end" = "start") { const s = edge === "start" ? e.start : e.end || e.start; return e.allDay ? parseDay(s.slice(0, 10)) : Date.parse(s); }
export function parseIcs(text: string, source = "导入") {
  if (typeof text !== "string") throw new CalError("invalid", "ICS 内容无效。"); if (text.length > 4 * 1024 * 1024) throw new CalError("limit", "ICS 文件过大（上限 4MB）。");
  const unfolded = text.replace(/\r?\n[ \t]/g, "").replace(/\r\n?/g, "\n"); const blocks: string[] = []; let cursor = 0;
  for (;;) { const start = unfolded.indexOf("BEGIN:VEVENT", cursor); if (start < 0) break; const bodyStart = start + 12; const end = unfolded.indexOf("END:VEVENT", bodyStart); if (end < 0) break; blocks.push(unfolded.slice(bodyStart, end)); cursor = end + 10; }
  const now = new Date().toISOString(); const events: CalEvent[] = []; let skipped = 0, recurring = 0;
  for (const block of blocks) {
    const p: Record<string, string> = {}; for (const line of block.split("\n")) { const i = line.indexOf(":"); if (i < 0) continue; const key = line.slice(0, i).split(";")[0].toUpperCase(); if (!(key in p)) p[key] = line.slice(i + 1); }
    if (p.RRULE) { recurring++; continue; }
    const st = parseIcsDate(p.DTSTART || "", ""); if (!st) { skipped++; continue; }
    const en = p.DTEND ? parseIcsDate(p.DTEND, "") : null; const title = clean(unescape(p.SUMMARY || ""), 200) || "未命名日程"; const uid = clean(p.UID || "", 160) || `${title}|${st.iso}`;
    let end = en?.iso || ""; if (!end && st.allDay) { const d = new Date(parseDay(st.iso)); d.setDate(d.getDate() + 1); end = dayString(d); } else if (!end) end = st.iso;
    events.push({ id: newId(), uid, title, start: st.iso, end, allDay: st.allDay, location: clean(unescape(p.LOCATION || ""), 200), description: clean(unescape(p.DESCRIPTION || ""), 2000), source: clean(source, 80), importedAt: now });
  }
  return { events, skipped, recurring, totalBlocks: blocks.length };
}
export function normalizeCalendar(raw: any): Data {
  const out: CalEvent[] = []; const now = new Date().toISOString(); const seen = new Set<string>();
  for (const x of Array.isArray(raw?.events) ? raw.events : []) {
    if (!x || typeof x !== "object") continue; const start = clean(x.start, 40); const allDay = !!x.allDay; if (allDay ? !/^\d{4}-\d{2}-\d{2}$/.test(start) : !Number.isFinite(Date.parse(start))) continue;
    const id = typeof x.id === "string" && /^ev_[a-f0-9]{8,24}$/.test(x.id) ? x.id : newId(); if (seen.has(id)) continue; seen.add(id);
    out.push({ id, uid: clean(x.uid, 160) || id, title: clean(x.title, 200) || "未命名日程", start, end: clean(x.end, 40) || start, allDay, location: clean(x.location, 200), description: clean(x.description, 2000), source: clean(x.source, 80), importedAt: typeof x.importedAt === "string" ? x.importedAt : now }); if (out.length >= 5000) break;
  }
  return { schemaVersion: 1, revision: Number.isSafeInteger(raw?.revision) && raw.revision >= 0 ? raw.revision : 0, events: out };
}
export class CalendarStore {
  private storage: { load: () => Promise<unknown>; save: (d: Data) => Promise<void> }; private data: Data | null = null; private writes: Promise<unknown> = Promise.resolve();
  constructor(storage: { load: () => Promise<unknown>; save: (d: Data) => Promise<void> }) { this.storage = storage; }
  private async read() { if (!this.data) this.data = normalizeCalendar(await this.storage.load()); return this.data; }
  private serial<T>(fn: () => Promise<T>): Promise<T> { const run = this.writes.then(fn, fn); this.writes = run.catch(() => {}); return run; }
  private async mutate(fn: (d: Data) => void) { return this.serial(async () => { const cur = await this.read(); const d = structuredClone(cur); d.revision = cur.revision + 1; fn(d); await this.storage.save(d); this.data = d; return d; }); }
  async importIcs(text: string, source = "导入") {
    const parsed = parseIcs(text, source); let added = 0, skipped = parsed.skipped, duplicates = 0; const warnings: string[] = [];
    if (parsed.recurring) warnings.push(`有 ${parsed.recurring} 条重复日程（RRULE）暂未展开，已跳过。`);
    if (parsed.events.length === 0 && parsed.recurring === 0) warnings.push("没有在文件中找到可导入的日程。");
    const data = await this.mutate((d) => { const keys = new Set(d.events.map((e) => `${e.uid}|${e.start}`)); for (const e of parsed.events) { const k = `${e.uid}|${e.start}`; if (keys.has(k)) { duplicates++; continue; } if (d.events.length >= 5000) throw new CalError("limit", "日历桥最多保存 5000 条日程。"); d.events.push(e); keys.add(k); added++; } });
    return { added, skipped, duplicates, recurringSkipped: parsed.recurring, total: data.events.length, warnings };
  }
  async upcoming(o: { days?: number; now?: number; limit?: number; today?: string } = {}) {
    const data = await this.read(); const rd = Number(o.days), rl = Number(o.limit); const days = Number.isFinite(rd) ? Math.min(366, Math.max(1, Math.floor(rd))) : 7; const limit = Number.isFinite(rl) ? Math.min(200, Math.max(1, Math.floor(rl))) : 50; const now = o.now ?? Date.now();
    const end = now + days * 86400000; const list = data.events.filter((e) => eventMs(e, "end") >= now && eventMs(e, "start") <= end).sort((a, b) => eventMs(a) - eventMs(b));
    return { today: o.today || dayString(new Date(now)), events: list.slice(0, limit), total: list.length, rangeEnd: new Date(end).toISOString() };
  }
  async day(date: string, now?: number) { if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || dayString(new Date(parseDay(date))) !== date) throw new CalError("invalid", "日期格式应为 YYYY-MM-DD。"); const start = parseDay(date), end = start + 86400000; const data = await this.read(); return data.events.filter((e) => eventMs(e, "end") > start && eventMs(e, "start") < end).sort((a, b) => eventMs(a) - eventMs(b)); }
  async search(o: { query?: string; from?: string; to?: string; limit?: number } = {}) {
    const q = clean(o.query, 100).toLowerCase(); const from = o.from ? (Number.isFinite(Date.parse(o.from)) ? Date.parse(o.from) : null) : null; const to = o.to ? (Number.isFinite(Date.parse(o.to)) ? Date.parse(o.to) : null) : null; if ((o.from && from === null) || (o.to && to === null)) throw new CalError("invalid", "时间范围格式无效。"); const rl = Number(o.limit); const limit = Number.isFinite(rl) ? Math.min(200, Math.max(1, Math.floor(rl))) : 50;
    const data = await this.read(); const list = data.events.filter((e) => { if (q && ![e.title, e.location, e.description].join("\n").toLowerCase().includes(q)) return false; if (from !== null && eventMs(e, "end") < from) return false; if (to !== null && eventMs(e, "start") > to) return false; return true; }).sort((a, b) => eventMs(a) - eventMs(b));
    return { events: list.slice(0, limit), total: list.length };
  }
  async remove(id: string, confirm: boolean) { if (confirm !== true) throw new CalError("invalid", "删除日程前需要明确确认（confirm: true）。"); await this.mutate((d) => { const i = d.events.findIndex((e) => e.id === id); if (i < 0) throw new CalError("not_found", "没有找到这条日程。"); d.events.splice(i, 1); }); return { removed: id }; }
  async clearSource(source: string, confirm: boolean) { if (confirm !== true) throw new CalError("invalid", "清空来源日程前需要明确确认（confirm: true）。"); let removed = 0; await this.mutate((d) => { const keep = d.events.filter((e) => e.source !== source); removed = d.events.length - keep.length; d.events = keep; }); return { removed }; }
  icsEscape(v: string) { return v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;"); }
  toIcs(events: CalEvent[]) { const l = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//WhaleLife//Calendar Bridge 0.1.0//CN", "CALSCALE:GREGORIAN"]; for (const e of events) { l.push("BEGIN:VEVENT", `UID:${(e.uid || e.id).replace(/[\r\n]/g, "").slice(0, 160)}`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`); if (e.allDay) { l.push(`DTSTART;VALUE=DATE:${e.start.slice(0, 10).replace(/-/g, "")}`); l.push(`DTEND;VALUE=DATE:${(e.end || e.start).slice(0, 10).replace(/-/g, "")}`); } else { l.push(`DTSTART:${new Date(e.start).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`); l.push(`DTEND:${new Date(e.end || e.start).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`); } l.push(`SUMMARY:${this.icsEscape(e.title)}`); if (e.location) l.push(`LOCATION:${this.icsEscape(e.location)}`); if (e.description) l.push(`DESCRIPTION:${this.icsEscape(e.description)}`); l.push("END:VEVENT"); } l.push("END:VCALENDAR", ""); return l.flatMap((line) => this.foldIcsLine(line)).join("\r\n"); }
  private foldIcsLine(line: string): string[] { if (Buffer.byteLength(line, "utf8") <= 75) return [line]; const out: string[] = []; let cur = "", bytes = 0; for (const ch of line) { const b = Buffer.byteLength(ch, "utf8"); if (bytes + b > 75) { out.push(cur); cur = " " + ch; bytes = 1 + b; } else { cur += ch; bytes += b; } } if (cur) out.push(cur); return out; }
  async exportIcs(range?: { from?: string; to?: string }) { if ((range?.from && !Number.isFinite(Date.parse(range.from))) || (range?.to && !Number.isFinite(Date.parse(range.to)))) throw new CalError("invalid", "时间范围格式无效。"); const all = (await this.read()).events; const chosen = range?.from || range?.to ? all.filter((e) => (!range?.from || eventMs(e, "end") >= Date.parse(range.from)) && (!range?.to || eventMs(e, "start") <= Date.parse(range.to))).sort((a, b) => eventMs(a) - eventMs(b)) : all.sort((a, b) => eventMs(a) - eventMs(b)); return this.toIcs(chosen); }
  async exportData() { const d = await this.read(); return { format: "whalelife-calendar-bridge", version: 1, exportedAt: new Date().toISOString(), events: structuredClone(d.events) }; }
}