(() => {
  const API = "/plugins/calendar-bridge/api/"; const $ = (id) => document.getElementById(id);
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x !== undefined) n.textContent = String(x); return n; };
  const msg = (n, s) => { n.textContent = s; n.hidden = !s; };
  async function api(p, b) { const r = await fetch(API + p, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) }); const d = await r.json().catch(() => null); if (!r.ok || !d?.ok) throw new Error(d?.message || "操作失败"); return d; }
  function fmt(e) {
    if (e.allDay) { const s = e.start.slice(0, 10), t = (e.end || e.start).slice(0, 10); return t && t !== s ? s + "（全天）" : s + "（全天）"; }
    const a = new Date(e.start), b = e.end ? new Date(e.end) : null; const opts = { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }; const sa = a.toLocaleString("zh-CN", opts); if (!b || +b === +a) return sa; const sameDay = a.toDateString() === b.toDateString(); return sa + " — " + (sameDay ? b.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }) : b.toLocaleString("zh-CN", opts));
  }
  function render(d, searchMode) {
    const list = $("list"); list.replaceChildren(); const events = d.events || [];
    if (!searchMode) $("badge").textContent = (d.total ?? events.length) + " 条";
    if (!events.length) { list.append(el("p", "cal-empty", searchMode ? "没有找到匹配的日程。" : "这段时间没有安排。可以先把课表或考试 .ics 导进来。")); return; }
    for (const e of events) {
      const row = el("article", "cal-item"); const top = el("div", "cal-top"); top.append(el("div", "cal-title", e.title));
      const del = el("button", "wl-btn wl-btn-ghost", "删除"); del.type = "button"; del.addEventListener("click", async () => { if (!window.confirm("确定删除「" + e.title + "」吗？")) return; try { msg($("error"), ""); await api("remove", { id: e.id, confirm: true }); await load(); msg($("notice"), "已删除日程。"); } catch (x) { msg($("error"), x.message); } });
      top.append(del); row.append(top, el("div", "cal-when", fmt(e)));
      if (e.description) row.append(el("div", "cal-desc", e.description));
      const meta = el("div", "cal-meta"); if (e.location) meta.append(el("span", "cal-pill", "地点：" + e.location)); if (e.source) meta.append(el("span", "cal-pill", "来源：" + e.source)); row.append(meta); list.append(row);
    }
  }
  async function load() { try { msg($("error"), ""); const q = $("query").value.trim(); const d = q ? await api("search", { query: q, limit: 100 }) : await api("upcoming", { days: Number($("days").value) || 7, limit: 100 }); render(d, !!q); } catch (e) { msg($("error"), e.message || "加载失败。"); } }
  let fileText = "";
  $("icsFile").addEventListener("change", async () => { const f = $("icsFile").files?.[0]; if (!f) return; try { if (f.size > 4 * 1024 * 1024) throw new Error("文件过大（上限 4MB）。"); fileText = await f.text(); $("icsText").value = fileText; $("source").value = f.name.replace(/\.ics$/i, "").slice(0, 80) || "文件导入"; msg($("error"), ""); msg($("notice"), "已读取文件，点「导入」保存到日历桥。"); } catch (e) { msg($("error"), e.message || "读取失败。"); } });
  $("importBtn").addEventListener("click", async () => { const ics = $("icsText").value.trim(); if (!ics) { msg($("error"), "请选择 .ics 文件或粘贴日历文本。"); return; } try { msg($("error"), ""); const d = await api("import", { ics, source: $("source").value.trim() || "手动导入" }); await load(); msg($("notice"), "导入完成：新增 " + d.added + " 条，重复跳过 " + d.duplicates + " 条" + (d.warnings?.length ? "；" + d.warnings.join(" ") : "。")); } catch (e) { msg($("error"), e.message); } });
  $("days").addEventListener("change", () => { $("query").value = ""; load(); });
  $("searchBtn").addEventListener("click", load); $("query").addEventListener("keydown", (e) => { if (e.key === "Enter") load(); });
  $("exportBtn").addEventListener("click", async () => { try { const d = await api("export", {}); const blob = new Blob([d.ics], { type: "text/calendar;charset=utf-8" }); const u = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = u; a.download = "日历桥-" + new Date().toISOString().slice(0, 10) + ".ics"; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); msg($("notice"), "已导出 .ics。"); } catch (e) { msg($("error"), e.message); } });
  load();
})();