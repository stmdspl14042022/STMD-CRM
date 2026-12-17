// Market returns: failed units sent back by customers, components issued from the store to repair them, and replacements
// issued from fresh production. Every step moves stock (see stock-core.js), and this screen shows where each return stands.
let A, filt = "open";
export function init(app) {
  A = app;
  A.VIEWS.push({ k: "rma", t: "Market returns", g: "Production", need: "rma", o: 6 });
  A.R.rma = view;
  Object.assign(A.fns, {
    rma: id => rmaForm(id ? A.S.rma.find(r => r.id === id) : null), rfilt: x => { filt = x; A.render(); },
    rmaIssue: id => issueForm(A.S.rma.find(r => r.id === id)), rmaOut: arg => { const [id, type] = arg.split("|"); outForm(A.S.rma.find(r => r.id === id), type); },
    rmaDelEv: arg => delEvent(arg), rmacsv: () => A.save(`STMD_market_returns_${A.today()}.csv`, csv())
  });
  const old = A.badges; A.badges = () => ({ ...(old ? old() : {}), rma: A.canR("rma") ? A.S.rma.filter(r => !st(r).closed).length : 0 });
}
const st = r => A.rmaStatus(r);
const customers = () => A.S.parties.filter(p => p.type !== "Vendor");
const products = () => A.S.parts.filter(p => p.kind === "Finished" || p.kind === "Patch board");
const LOC = { PROD: "Production store", MAIN: "Main store" };
const OUT = {
  back: { t: "Repaired, sent back to customer", btn: "Repaired → back to customer", note: "The repaired unit goes back to the customer. It counts against both the units at repair and what the customer is owed." },
  stock: { t: "Repaired, moved to main store", btn: "Repaired → main store", note: "The repaired unit goes into the main store as good stock, for example after the customer has already had a replacement." },
  scrap: { t: "Scrapped", btn: "Scrap", note: "The failed unit can’t be repaired and is written off." },
  replace: { t: "Replacement issued", btn: "Issue replacement", note: "A unit from fresh production goes from the main store to the customer, without an invoice." }
};
const issueVal = r => (r.issues || []).reduce((a, i) => a + (i.lines || []).reduce((b, l) => b + l.q * (+A.P(l.p).buy || 0), 0), 0);
const status = r => r.status === "Cancelled" ? "Cancelled" : st(r).closed ? "Closed" : "Open";
const CH = { Open: "v", Closed: "ok", Cancelled: "bad" };
const chip = s => `<span class="chip ${CH[s] || ""}">${A.esc(s)}</span>`;
const n = v => v ? A.qty(v) : "–";

function view() {
  const t = A.today(), mon = t.slice(0, 7), all = A.S.rma.filter(r => r.status !== "Cancelled"), open = all.filter(r => !st(r).closed);
  const rows = A.S.rma.filter(r => filt === "all" || (filt === "open" ? status(r) === "Open" : status(r) === "Closed"))
    .filter(A.inFY).filter(r => A.match(r.no, A.PT(r.party).name, A.P(r.fg).code, r.custRef)).sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  const sumS = (list, k) => list.reduce((a, r) => a + Math.max(0, st(r)[k]), 0);
  const monEv = type => all.reduce((a, r) => a + (r.outs || []).filter(o => o.type === type && (o.date || "").startsWith(mon)).reduce((b, o) => b + (+o.qty || 0), 0), 0);
  const monIssue = all.reduce((a, r) => a + (r.issues || []).filter(i => (i.date || "").startsWith(mon)).reduce((b, i) => b + (i.lines || []).reduce((c, l) => c + l.q * (+A.P(l.p).buy || 0), 0), 0), 0);
  const byC = {}; all.forEach(r => { const s = st(r), c = byC[r.party] ||= { rec: 0, back: 0, replace: 0, owed: 0, atRepair: 0 }; c.rec += s.qty; c.back += s.back; c.replace += s.replace; c.owed += Math.max(0, s.owed); c.atRepair += Math.max(0, s.atRepair); });
  const byP = {}; all.forEach(r => { const s = st(r), c = byP[r.fg] ||= { rec: 0, scrap: 0, comp: 0 }; c.rec += s.qty; c.scrap += s.scrap; c.comp += issueVal(r); });
  return A.head("Market returns", "Failed units returned by customers. Record what came back, the components issued from the store to repair them, and replacements issued from fresh production. Returned units are kept apart from good stock until repaired or scrapped.",
    A.search("Search return, customer, product…") + `<button class="btn" data-fn="rmacsv">Download CSV</button>${A.canW("rma") ? `<button class="btn pri" data-fn="rma">Record market return</button>` : ""}`) +
    `<div class="kpis"><div class="kpi"><span>Open returns</span><b>${open.length}</b><small>${A.qty(open.reduce((a, r) => a + st(r).qty, 0))} units</small></div>
      <div class="kpi"><span>Units at repair</span><b>${A.qty(sumS(open, "atRepair"))}</b><small>not yet repaired or scrapped</small></div>
      <div class="kpi"><span>Owed to customers</span><b>${A.qty(sumS(open, "owed"))}</b><small>no repaired unit or replacement yet</small></div>
      <div class="kpi"><span>Replacements this month</span><b>${A.qty(monEv("replace"))}</b><small>${A.qty(monEv("back"))} repaired and sent back</small></div>
      <div class="kpi"><span>Repair components this month</span><b>₹${A.inr(monIssue)}</b><small>at purchase rate</small></div></div>
    <div class="sheet"><div class="tools" style="padding:10px 12px 0">${[["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([k, l]) => `<button class="btn sm${k === filt ? " pri" : ""}" data-fn="rfilt" data-arg="${k}">${l}</button>`).join(" ")}</div>
    <div class="dbody scroll"><table class="stack"><thead><tr><th>Return</th><th>Customer</th><th>Product</th><th class="num">Received</th><th class="num">Repaired → customer</th><th class="num">Repaired → stock</th><th class="num">Scrapped</th><th class="num">Replaced</th><th class="num">At repair</th><th class="num">Owed</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(r => { const s = st(r);
      return `<tr><td><b>${A.esc(r.no)}</b><span class="sub">${A.dmy(r.date)}${r.custRef ? " · " + A.esc(r.custRef) : ""}</span></td><td>${A.esc(A.PT(r.party).name)}</td><td>${A.esc(A.P(r.fg).code)}<span class="sub">${A.esc(A.P(r.fg).cat || "")}</span></td>
      <td class="num"><b>${A.qty(s.qty)}</b></td><td class="num">${n(s.back)}</td><td class="num">${n(s.stock)}</td><td class="num">${n(s.scrap)}</td><td class="num">${n(s.replace)}</td>
      <td class="num">${s.atRepair > 0 ? `<span class="chip warn">${A.qty(s.atRepair)}</span>` : "–"}</td><td class="num">${s.owed > 0 ? `<span class="chip bad">${A.qty(s.owed)}</span>` : "–"}</td><td>${chip(status(r))}</td>
      <td class="num"><button class="btn sm" data-fn="rma" data-arg="${A.esc(r.id)}">Open</button></td></tr>`; }).join("") || A.emptyRow(12, "No market returns here.")}</tbody></table></div></div>
    ${all.length ? `<div class="grid2" style="margin-top:14px"><div class="sheet"><h2>By customer</h2><table class="stack"><thead><tr><th>Customer</th><th class="num">Received</th><th class="num">Repaired → customer</th><th class="num">Replaced</th><th class="num">At repair</th><th class="num">Owed</th></tr></thead><tbody>${Object.entries(byC).sort((a, b) => b[1].rec - a[1].rec).map(([pid, c]) => `<tr><td>${A.esc(A.PT(pid).name)}</td><td class="num">${A.qty(c.rec)}</td><td class="num">${n(c.back)}</td><td class="num">${n(c.replace)}</td><td class="num">${n(c.atRepair)}</td><td class="num">${c.owed ? `<b>${A.qty(c.owed)}</b>` : "–"}</td></tr>`).join("")}</tbody></table></div>
      <div class="sheet"><h2>By product</h2><table class="stack"><thead><tr><th>Product</th><th class="num">Returned</th><th class="num">Scrapped</th><th class="num">Components used ₹</th></tr></thead><tbody>${Object.entries(byP).sort((a, b) => b[1].rec - a[1].rec).map(([pid, c]) => `<tr><td>${A.esc(A.P(pid).code)}<span class="sub">${A.esc(A.P(pid).cat || "")}</span></td><td class="num">${A.qty(c.rec)}</td><td class="num">${n(c.scrap)}</td><td class="num">${A.inr(c.comp)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}`;
}

function rmaForm(r) {
  const isNew = !r, can = A.canW("rma"); r = r ? JSON.parse(JSON.stringify(r)) : { date: A.today(), qty: "", issues: [], outs: [], status: "Active" }; if (isNew) r.no = A.nextNo("rma", r.date);
  const s = isNew ? null : st(r), locked = !isNew && ((r.issues || []).length || (r.outs || []).length);
  const ev = isNew ? "" : `<div class="kpis" style="margin-top:12px"><div class="kpi"><span>Received</span><b>${A.qty(s.qty)}</b></div><div class="kpi"><span>At repair</span><b>${A.qty(Math.max(0, s.atRepair))}</b></div><div class="kpi"><span>Owed to customer</span><b>${A.qty(Math.max(0, s.owed))}</b></div><div class="kpi"><span>Components issued</span><b>₹${A.inr(issueVal(r))}</b></div></div>
    <div class="sec">Components issued for repair</div>
    <table class="lines"><thead><tr><th>Date</th><th>From</th><th>Components</th><th class="num">Value ₹</th><th></th></tr></thead><tbody>${(r.issues || []).map(i => `<tr><td>${A.dmy(i.date)}</td><td>${LOC[i.from] || i.from}</td><td>${(i.lines || []).map(l => `${A.esc(A.P(l.p).code)} × ${A.qty(l.q)}`).join("<br>")}${i.note ? `<span class="sub">${A.esc(i.note)}</span>` : ""}</td><td class="num">${A.inr((i.lines || []).reduce((a, l) => a + l.q * (+A.P(l.p).buy || 0), 0))}</td><td>${can ? `<button type="button" class="btn sm ghost" data-fn="rmaDelEv" data-arg="${A.esc(r.id)}|issues|${A.esc(i.id)}" aria-label="Remove">✕</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="5" class="note">None yet.</td></tr>'}</tbody></table>
    ${can && r.status !== "Cancelled" ? `<button type="button" class="btn sm" data-fn="rmaIssue" data-arg="${A.esc(r.id)}">Issue components</button>` : ""}
    <div class="sec">Repairs and replacements</div>
    <table class="lines"><thead><tr><th>Date</th><th>What happened</th><th class="num">Qty</th><th></th></tr></thead><tbody>${(r.outs || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map(o => `<tr><td>${A.dmy(o.date)}</td><td>${A.esc(OUT[o.type]?.t || o.type)}${o.note ? `<span class="sub">${A.esc(o.note)}</span>` : ""}</td><td class="num">${A.qty(o.qty)}</td><td>${can ? `<button type="button" class="btn sm ghost" data-fn="rmaDelEv" data-arg="${A.esc(r.id)}|outs|${A.esc(o.id)}" aria-label="Remove">✕</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="4" class="note">None yet.</td></tr>'}</tbody></table>
    ${can && r.status !== "Cancelled" ? `<div class="tools">${Object.entries(OUT).map(([k, o]) => `<button type="button" class="btn sm${k === "replace" ? " pri" : ""}" data-fn="rmaOut" data-arg="${A.esc(r.id)}|${k}">${o.btn}</button>`).join("")}</div>` : ""}`;
  A.open(isNew ? "Record market return" : "Market return " + r.no, `<form id="f" class="form">${A.F("no", "Return no. *", r.no, "text", "required")}${A.F("date", "Received on *", r.date, "date", "required")}
    ${A.SEL("party", "Customer *", r.party || "", [["", "Choose customer…"], ...customers().map(c => [c.id, c.name])])}${A.SEL("fg", "Product *", r.fg || "", [["", "Choose product…"], ...products().map(p => [p.id, p.code + (p.cat ? " · " + p.cat : "")])])}
    ${A.F("qty", "Quantity received *", r.qty, "number", 'min="1" step="1" required')}${A.F("custRef", "Customer’s challan / ref.", r.custRef)}
    ${isNew ? "" : A.SEL("status", "Status", r.status === "Cancelled" ? "Cancelled" : "Active", [["Active", "Active"], ["Cancelled", "Cancelled (entered by mistake)"]])}${A.F("notes", "Notes", r.notes, "textarea")}</form>${ev}<div class="err" id="er"></div>`,
    `${!isNew && can && !locked ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button>${can ? `<button class="btn pri" id="sv">${isNew ? "Save return" : "Save"}</button>` : ""}`);
  const f = A.$("#f");
  if (!can) { f.querySelectorAll("input,select,textarea").forEach(x => x.disabled = true); return; }
  if (locked) { f.fg.disabled = true; }
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; const v = { ...r, ...Object.fromEntries(new FormData(f)) }; v.fg = r.fg || v.fg; v.qty = +v.qty;
    if (!v.party || !v.fg) { A.$("#er").textContent = "Choose the customer and the product."; return; }
    if (!isNew) { const t = st({ ...v }); if (t.atRepair < 0 || t.owed < 0) { A.$("#er").textContent = "The quantity can’t be less than what has already been repaired, scrapped or replaced."; return; } }
    const saved = await A.put("rma", v); A.toast(isNew ? "Market return saved" : "Saved"); if (isNew) rmaForm(saved); else A.close(); };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => A.ask("Delete market return " + r.no + "?", async () => { await A.del("rma", r.id); A.close(); });
}

function issueForm(r) {
  const lines = [{ p: "", q: "" }]; let from = "PROD";
  A.open("Issue components · " + r.no, `<form id="f2" class="form">${A.F("date", "Issued on *", A.today(), "date", "required")}${A.SEL("from", "Issue from", from, [["PROD", "Production store"], ["MAIN", "Main store"]])}${A.F("note", "Note (e.g. who repaired it)", "")}</form>
    <div class="sec">Components</div><div class="scroll"><table class="lines"><thead><tr><th>Component</th><th class="num">In store</th><th class="num">Qty</th><th></th></tr></thead><tbody id="ln2"></tbody></table></div>
    <button class="btn sm" id="addl2" type="button">Add component</button><div class="err" id="er2"></div>`,
    `<button class="btn" id="bk">Back</button><button class="btn pri" id="ok2">Issue</button>`);
  const g = A.$("#f2"), ln = A.$("#ln2");
  const draw = () => { ln.innerHTML = lines.map((l, i) => `<tr><td style="min-width:240px"><select data-i="${i}" data-k="p" aria-label="Component"><option value="">Choose…</option>${A.S.parts.filter(p => p.id !== r.fg).map(p => `<option value="${A.esc(p.id)}" ${p.id === l.p ? "selected" : ""}>${A.esc(p.code)}${p.desc ? " — " + A.esc(p.desc) : ""}</option>`).join("")}</select></td><td class="num">${l.p ? A.qty(A.stockOf(l.p, from)) : ""}</td><td><input class="q num" type="number" min="0" step="1" data-i="${i}" data-k="q" value="${A.esc(l.q)}" aria-label="Quantity"></td><td><button type="button" class="btn sm ghost" data-rl="${i}" aria-label="Remove">✕</button></td></tr>`).join(""); };
  ln.addEventListener("input", e => { const t = e.target, i = +t.dataset.i, k = t.dataset.k; if (!k) return; lines[i][k] = t.value; if (k === "p") draw(); });
  ln.addEventListener("click", e => { const x = e.target.closest("[data-rl]"); if (x) { lines.splice(+x.dataset.rl, 1); if (!lines.length) lines.push({ p: "", q: "" }); draw(); } });
  A.$("#addl2").onclick = () => { lines.push({ p: "", q: "" }); draw(); }; g.from.onchange = () => { from = g.from.value; draw(); }; draw();
  A.$("#bk").onclick = () => rmaForm(r);
  let warned = false;
  A.$("#ok2").onclick = async () => { if (!g.reportValidity()) return; const ls = lines.filter(l => l.p && +l.q > 0).map(l => ({ p: l.p, q: +l.q }));
    if (!ls.length) { A.$("#er2").textContent = "Add at least one component with a quantity."; return; }
    const short = ls.filter(l => l.q > A.stockOf(l.p, g.from.value)).map(l => A.P(l.p).code);
    if (short.length && !warned) { warned = true; A.$("#er2").textContent = `Not enough in the ${LOC[g.from.value].toLowerCase()}: ${short.join(", ")}. Press Issue again to issue anyway.`; return; }
    const v = { ...r, issues: [...(r.issues || []), { id: crypto.randomUUID(), date: g.date.value, from: g.from.value, note: g.note.value, lines: ls }] };
    const saved = await A.put("rma", v); A.toast("Components issued"); rmaForm(saved); };
}

function outForm(r, type) {
  const s = st(r), o = OUT[type], def = Math.max(0, type === "back" ? Math.min(s.atRepair, s.owed) : type === "replace" ? s.owed : s.atRepair);
  const main = A.stockOf(r.fg, "MAIN");
  A.open(o.btn + " · " + r.no, `<form id="f3" class="form">${A.F("date", "Date *", A.today(), "date", "required")}${A.F("qty", "Quantity *", def || "", "number", 'min="1" step="1" required')}${A.F("note", type === "replace" ? "Delivery challan / note" : "Note", "")}</form>
    <p class="note">${o.note}${type === "replace" ? ` Main store has ${A.qty(main)} × ${A.esc(A.P(r.fg).code)}.` : ""}</p><div class="err" id="er3"></div>`,
    `<button class="btn" id="bk3">Back</button><button class="btn pri" id="ok3">Save</button>`);
  const g = A.$("#f3"); A.$("#bk3").onclick = () => rmaForm(r);
  A.$("#ok3").onclick = async () => { if (!g.reportValidity()) return; const q = +g.qty.value;
    const v = { ...r, outs: [...(r.outs || []), { id: crypto.randomUUID(), type, date: g.date.value, qty: q, note: g.note.value }] }, t = st(v);
    if (t.atRepair < 0) { A.$("#er3").textContent = `Only ${A.qty(s.atRepair)} unit(s) are still at repair.`; return; }
    if (t.owed < 0) { A.$("#er3").textContent = `The customer is owed only ${A.qty(s.owed)} unit(s).`; return; }
    if (type === "replace" && q > main && !g.dataset.ok) { g.dataset.ok = 1; A.$("#er3").textContent = `Only ${A.qty(main)} in the main store. Press Save again to issue anyway.`; return; }
    const saved = await A.put("rma", v); A.toast(o.t); rmaForm(saved); };
}

function delEvent(arg) {
  const [id, key, evId] = arg.split("|"), r = A.S.rma.find(x => x.id === id); if (!r) return;
  A.ask("Remove this entry? Its stock movement is undone.", async () => { const saved = await A.put("rma", { ...r, [key]: (r[key] || []).filter(e => e.id !== evId) }); rmaForm(saved); }, "Remove");
}

function csv() {
  const q = v => { v = String(v ?? ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [["Return no", "Received on", "Customer", "Product", "Customer ref", "Received", "Repaired to customer", "Repaired to stock", "Scrapped", "Replaced", "At repair", "Owed", "Components value", "Status"],
    ...A.S.rma.slice().sort((a, b) => a.date.localeCompare(b.date)).map(r => { const s = st(r); return [r.no, r.date, A.PT(r.party).name, A.P(r.fg).code, r.custRef, s.qty, s.back, s.stock, s.scrap, s.replace, Math.max(0, s.atRepair), Math.max(0, s.owed), A.n2(issueVal(r)), status(r)]; })]
    .map(r => r.map(q).join(",")).join("\n");
}
