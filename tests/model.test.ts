import test from "node:test";
import assert from "node:assert/strict";
import { CalendarStore, parseIcs } from "../lib/model.ts";
function mem() { let data: any = {}; return { get data() { return data; }, storage: { load: async () => structuredClone(data), save: async (n: any) => { data = structuredClone(n); } } }; }
const ICS = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:a1", "DTSTART:20261231T090000", "DTEND:20261231T103000", "SUMMARY:动画分镜课", "LOCATION:教学楼302", "DESCRIPTION:带数位板\\n第二章", "END:VEVENT", "BEGIN:VEVENT", "UID:a2", "DTSTART;VALUE=DATE:20270101", "SUMMARY:元旦放假", "END:VEVENT", "BEGIN:VEVENT", "UID:a3", "DTSTART:20270102T090000", "DTEND:20270102T100000", "RRULE:FREQ=WEEKLY", "SUMMARY:每周例会", "END:VEVENT", "BEGIN:VEVENT", "UID:a4", "DTSTART:20270103T090000", "SUMMARY:折行", " ", "描述测试", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
test("ICS 解析：单次、全天、重复跳过、折行", () => {
  const p = parseIcs(ICS, "课表"); assert.equal(p.events.length, 3); assert.equal(p.recurring, 1); assert.equal(p.skipped, 0);
  const e = p.events.find((x) => x.title === "动画分镜课")!; assert.equal(e.allDay, false); assert.equal(e.location, "教学楼302"); assert.equal(e.description, "带数位板\n第二章"); assert.ok(Number.isFinite(Date.parse(e.start)));
  const d = p.events.find((x) => x.title === "元旦放假")!; assert.equal(d.allDay, true); assert.equal(d.start, "2027-01-01"); assert.equal(d.end, "2027-01-02");
});
test("导入去重、近期查询、按天与关键词搜索", async () => {
  const m = mem(); const s = new CalendarStore(m.storage); const r = await s.importIcs(ICS, "课表"); assert.equal(r.added, 3); assert.equal(r.duplicates, 0); assert.equal(r.warnings.some((w) => w.includes("RRULE")), true);
  const again = await s.importIcs(ICS, "课表"); assert.equal(again.added, 0); assert.equal(again.duplicates, 3);
  const now = new Date(2026, 11, 30, 12).getTime(); const up = await s.upcoming({ days: 5, now }); assert.equal(up.total, 3); assert.equal(up.events[0].title, "动画分镜课");
  const day = await s.day("2027-01-01"); assert.equal(day.length, 1); assert.equal(day[0].title, "元旦放假");
  assert.equal((await s.search({ query: "数位板" })).total, 1); assert.equal((await s.search({ query: "不存在" })).total, 0);
  await assert.rejects(() => s.day("2027-13-01"), /日期格式/); await assert.rejects(() => s.search({ from: "bad" }), /时间范围/);
});
test("导出 ICS 往返、删除保护、清空来源", async () => {
  const m = mem(); const s = new CalendarStore(m.storage); await s.importIcs(ICS, "课表"); const out = await s.exportIcs(); assert.ok(out.includes("BEGIN:VEVENT")); assert.equal((out.match(/END:VEVENT/g) || []).length, 3); assert.ok(out.includes("DESCRIPTION:带数位板\\n第二章")); assert.ok(out.includes("DTSTART;VALUE=DATE:20270101"));
  const round = parseIcs(out, "回导"); assert.equal(round.events.length, 3); assert.equal(round.events.some((e) => e.title === "动画分镜课"), true);
  const first = (await s.search({})).events[0]; await assert.rejects(() => s.remove(first.id, false), /确认/); await s.remove(first.id, true); assert.equal((await s.search({})).total, 2);
  assert.equal((await s.clearSource("课表", true)).removed, 2); assert.equal((await s.search({})).total, 0);
  const empty = await s.importIcs("", "空"); assert.equal(empty.added, 0); assert.equal(empty.warnings.some((w) => w.includes("没有在文件")), true);
});