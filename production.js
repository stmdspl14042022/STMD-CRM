// Production: bills of materials (BOM) and production orders for decoders, drivers, modules and chargers.
// A completed order uses components from stock, adds the good units to the main store and keeps rejected units
// apart in the Rejected store (no failure reasons are recorded).
let A;
export function init(app) {
  A = app;
  A.VIEWS.push({ k: "prod", t: "Production orders", g: "Production", need: "prod", o: 4 }, { k: "boms", t: "Bills of materials", g: "Production", need: "boms", o: 5 });
  Object.assign(A.R, { prod: viewProd, boms: viewBoms });
  Object.assign(A.fns, { bom: id => bomForm(id ? A.S.boms.find(b => b.id === id) : null), mo: id => moForm(id ? A.S.prod.find(m => m.id === id) : null), makeFrom: id => moForm(null, id) });
  const old = A.badges; A.badges = () => ({ ...(old ? old() : {}), prod: A.canR("prod") ? A.S.prod.filter(m => m.status === "Planned").length : 0 });
}
const fgs = () => A.S.parts.filter(p => p.kind === "Finished");
const made = () => A.S.parts.filter(p => p.kind === "Finished" || p.kind === "Patch board");
const PS = id => A.stockOf(id, "PROD");
const comps = () => A.S.parts; // finished goods can also be sub-assemblies (e.g. a module inside a driver)
const bomCost = b => A.n2((b.lines || []).reduce((a, l) => a + (+l.q || 0) * (+A.P(l.p).buy || 0), 0) + (+b.conv || 0));
const canMake = b => (b.lines || []).filter(l => +l.q > 0).reduce((m, l) => Math.min(m, Math.floor(Math.max(0, PS(l.p)) / +l.q)), Infinity);
const fmtMake = n => n === Infinity ? "–" : A.qty(n);

/* ---------------- BOMs ---------------- */
function viewBoms() {
  const rows = A.S.boms.filter(b => A.match(A.P(b.fg).code, A.P(b.fg).desc, A.P(b.fg).cat, b.name)).sort((a, b) => String(A.P(a.fg).code).localeCompare(String(A.P(b.fg).code)));
  return A.head("Bills of materials", "Patch board BOMs list what the SMT vendor places; product BOMs list the patch board and parts assembled in-house. Stock counts are from the production store.", A.search("Search product…") + `<button class="btn pri" data-new="boms" data-fn="bom">New BOM</button>`) +
    (fgs().length ? "" : `<p class="note">First add your products in Parts Master with Type = “Finished good” (category Decoder, Driver, Module or Charger), and each SMT-assembled PCB with Type = “Patch board”.</p>`) +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Item</th><th>BOM type</th><th class="num">Components</th><th class="num">Cost / unit ₹</th><th class="num">Can make now</th><th>Short of</th><th></th></tr></thead><tbody>${rows.map(b => { const p = A.P(b.fg), n = canMake(b), short = (b.lines || []).filter(l => PS(l.p) < +l.q).map(l => A.P(l.p).code);
      return `<tr><td><b>${A.esc(p.code)}</b><span class="sub">${A.esc(p.cat || "")} ${A.esc(p.desc || "")}</span></td><td>${p.kind === "Patch board" ? A.chip("SMT") : "Assembly"} ${A.esc(b.name || "")}${b.active === false ? " " + A.chip("Inactive") : ""}</td><td class="num">${(b.lines || []).length}</td><td class="num">${A.inr(bomCost(b))}</td><td class="num"><b>${fmtMake(n)}</b></td><td>${short.length ? `<span class="chip warn">${A.esc(short.slice(0, 3).join(", "))}${short.length > 3 ? "…" : ""}</span>` : ""}</td><td class="num"><button class="btn sm" data-fn="bom" data-arg="${A.esc(b.id)}">Open</button>${A.canW("prod") && p.kind === "Finished" ? ` <button class="btn sm pri" data-fn="makeFrom" data-arg="${A.esc(b.id)}">Make</button>` : ""}${A.canW("smt") && p.kind === "Patch board" ? ` <button class="btn sm pri" data-fn="smtFrom" data-arg="${A.esc(b.id)}">Send for SMT</button>` : ""}</td></tr>`; }).join("") || A.emptyRow(7, "No BOMs yet.")}</tbody></table></div>`;
}
function bomForm(b) {
  const isNew = !b; b = b ? JSON.parse(JSON.stringify(b)) : { name: "V1", active: true, conv: 0, lines: [{ p: "", q: "" }] };
  const ro = !A.canW("boms");
  A.open(isNew ? "New bill of materials" : "BOM · " + A.P(b.fg).code, `<form id="f" class="form">${A.SEL("fg", "Item made *", b.fg || "", [["", "Choose finished good or patch board…"], ...made().map(p => [p.id, p.code + " · " + (p.kind === "Patch board" ? "Patch board (SMT)" : p.cat || "Finished")])])}${A.F("name", "Version", b.name)}
    ${A.F("conv", "Labour, overhead or SMT charge per unit ₹", b.conv, "number", 'step="0.01" min="0"')}${A.SEL("active", "Status", b.active === false ? "no" : "yes", [["yes", "Active"], ["no", "Inactive"]])}${A.F("notes", "Notes", b.notes, "textarea")}</form>
    <div class="sec">Components for ONE unit</div><div class="scroll"><table class="lines"><thead><tr><th>Component</th><th class="num">Qty / unit</th><th class="num">Rate ₹</th><th class="num">Cost ₹</th><th class="num">Production store</th><th></th></tr></thead><tbody id="ln"></tbody></table></div>
    <button class="btn sm" id="addl" type="button">Add component</button><div class="tot" id="tot"></div><div class="err" id="er"></div>`,
    `${!isNew && !ro ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button>${ro ? "" : `<button class="btn pri" id="sv">Save BOM</button>`}`);
  const f = A.$("#f"), ln = A.$("#ln");
  const draw = () => { ln.innerHTML = b.lines.map((l, i) => { const p = A.P(l.p); return `<tr><td style="min-width:220px"><select data-i="${i}" data-k="p" aria-label="Component"><option value="">Choose…</option>${comps().filter(x => x.id !== f.fg.value).map(x => `<option value="${A.esc(x.id)}" ${x.id === l.p ? "selected" : ""}>${A.esc(x.code)}${x.desc ? " — " + A.esc(x.desc) : ""}</option>`).join("")}</select></td><td><input class="q num" type="number" step="0.0001" min="0" data-i="${i}" data-k="q" value="${A.esc(l.q)}" aria-label="Quantity per unit"></td><td class="num">${l.p ? A.inr(p.buy) : ""}</td><td class="num" id="c${i}">${l.p ? A.inr((+l.q || 0) * (+p.buy || 0)) : ""}</td><td class="num">${l.p ? A.qty(PS(l.p)) : ""}</td><td><button type="button" class="btn sm ghost" data-rl="${i}" aria-label="Remove">✕</button></td></tr>`; }).join(""); tot(); };
  const tot = () => { b.conv = +f.conv.value || 0; b.lines.forEach((l, i) => { const c = A.$("#c" + i); if (c && l.p) c.textContent = A.inr((+l.q || 0) * (+A.P(l.p).buy || 0)); });
    const mat = A.n2(b.lines.reduce((a, l) => a + (+l.q || 0) * (+A.P(l.p).buy || 0), 0)), n = canMake(b);
    A.$("#tot").innerHTML = `<span>Material cost</span><b>₹${A.inr(mat)}</b><span>Labour / SMT charge</span><b>₹${A.inr(b.conv)}</b><span class="g">Cost per unit</span><b class="g">₹${A.inr(mat + b.conv)}</b><span>Selling rate</span><b>₹${A.inr(A.P(f.fg.value).sell)}</b><span>Can make from stock</span><b>${fmtMake(n)}</b>`; };
  ln.addEventListener("input", e => { const t = e.target, i = +t.dataset.i, k = t.dataset.k; if (k === undefined) return; b.lines[i][k] = t.value; if (k === "p") draw(); else tot(); });
  ln.addEventListener("click", e => { const x = e.target.closest("[data-rl]"); if (x) { b.lines.splice(+x.dataset.rl, 1); if (!b.lines.length) b.lines.push({ p: "", q: "" }); draw(); } });
  A.$("#addl").onclick = () => { b.lines.push({ p: "", q: "" }); draw(); }; f.conv.oninput = tot; f.fg.onchange = draw; draw();
  if (ro) { A.$("#dB").querySelectorAll("input,select,textarea,button").forEach(x => x.disabled = true); return; }
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; const v = { ...b, ...A.form() }; v.active = v.active !== "no"; v.conv = +v.conv || 0;
    v.lines = b.lines.filter(l => l.p && +l.q > 0).map(l => ({ p: l.p, q: +l.q }));
    if (!v.lines.length) { A.$("#er").textContent = "Add at least one component."; return; }
    if (v.lines.some(l => l.p === v.fg)) { A.$("#er").textContent = "A product can’t be its own component."; return; }
    await A.put("boms", v); A.close(); A.toast("BOM saved"); };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => { if (A.S.prod.some(m => m.bom === b.id)) { A.$("#er").textContent = "Used by production orders — set it Inactive instead."; return; } A.ask("Delete this BOM?", async () => { await A.del("boms", b.id); A.close(); }); };
}

/* ---------------- production orders ---------------- */
function viewProd() {
  const rows = A.S.prod.filter(A.inFY).filter(m => A.match(m.no, A.P(m.fg).code, A.P(m.fg).cat, m.status)).sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  const mon = A.today().slice(0, 7), made = A.S.prod.filter(m => m.status === "Completed" && (m.doneDate || "").startsWith(mon));
  const byCat = {}, rejCat = {}; made.forEach(m => { const c = A.P(m.fg).cat || "Other"; byCat[c] = (byCat[c] || 0) + (+m.made || 0); rejCat[c] = (rejCat[c] || 0) + (+m.rejected || 0); });
  return A.head("Production orders", "Assembly of decoders, drivers, modules and chargers. Completing an order uses patch boards and parts from the production store, adds the good units to the main store and keeps rejected units separate in the Rejected store.", A.search("Search order, product…") + `<button class="btn pri" data-new="prod" data-fn="mo">New production order</button>`) +
    `<div class="kpis">${["Decoder", "Driver", "Module", "Charger"].map(c => `<div class="kpi"><span>${c}s made this month</span><b>${A.qty(byCat[c] || 0)}</b><small>${A.S.prod.filter(m => m.status === "Planned" && A.P(m.fg).cat === c).reduce((a, m) => a + (+m.qty || 0), 0).toLocaleString("en-IN")} planned${rejCat[c] ? ` · ${rejCat[c].toLocaleString("en-IN")} rejected` : ""}</small></div>`).join("")}</div>
    <div class="sheet scroll"><table class="stack"><thead><tr><th>Order</th><th>Date</th><th>Product</th><th class="num">Qty (good)</th><th class="num">Rejected</th><th class="num">Cost / unit ₹</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(m => `<tr><td><b>${A.esc(m.no)}</b></td><td>${A.dmy(m.date)}${m.doneDate ? `<span class="sub">done ${A.dmy(m.doneDate)}</span>` : ""}</td><td>${A.esc(A.P(m.fg).code)}<span class="sub">${A.esc(A.P(m.fg).cat || "")}</span></td><td class="num">${m.status === "Completed" ? A.qty(m.made) + (+m.made !== +m.qty ? `<span class="sub">of ${A.qty(m.qty)}</span>` : "") : A.qty(m.qty)}</td><td class="num">${+m.rejected ? `<span class="chip warn">${A.qty(m.rejected)}</span>` : "–"}</td><td class="num">${m.unitCost ? A.inr(m.unitCost) : "–"}</td><td>${A.chip(m.status)}</td><td class="num"><button class="btn sm" data-fn="mo" data-arg="${A.esc(m.id)}">Open</button></td></tr>`).join("") || A.emptyRow(8, "No production orders yet.")}</tbody></table></div>`;
}
function moForm(m, bomId) {
  const isNew = !m; const pre = bomId ? A.S.boms.find(b => b.id === bomId) : null;
  m = m ? JSON.parse(JSON.stringify(m)) : { date: A.today(), status: "Planned", qty: "", fg: pre?.fg || "", bom: pre?.id || "" }; if (isNew) m.no = A.nextNo("prod", m.date);
  const can = A.canW("prod"), done = m.status === "Completed", bomsFor = fg => A.S.boms.filter(b => b.fg === fg && (b.active !== false || b.id === m.bom));
  A.open(isNew ? "New production order" : "Production " + m.no, `<form id="f" class="form">${A.F("no", "Order no. *", m.no, "text", "required")}${A.F("date", "Planned date *", m.date, "date", "required")}
    ${A.SEL("fg", "Product *", m.fg, [["", "Choose product…"], ...fgs().filter(p => A.S.boms.some(b => b.fg === p.id)).map(p => [p.id, p.code + (p.cat ? " · " + p.cat : "")])])}<span id="bs" style="display:contents"></span>
    ${A.F("qty", "Quantity to make *", m.qty, "number", 'min="1" step="1" required')}${A.F("notes", "Notes", m.notes, "text")}
    ${done ? `${A.F("doneDate", "Completed on", m.doneDate, "date")}${A.F("made", "Good quantity", m.made, "number")}${A.F("rejected", "Rejected quantity", m.rejected || 0, "number")}` : ""}</form>
    <div class="sec">${done ? "Components used" : "Components needed"}</div><div class="scroll"><table class="lines"><thead><tr><th>Component</th><th class="num">Per unit</th><th class="num">Needed</th><th class="num">Production store</th><th class="num">${done ? "Used" : "Use"}</th></tr></thead><tbody id="ln"></tbody></table></div><div class="tot" id="tot"></div><div class="err" id="er"></div>`,
    `${!isNew && can && !done ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button>
    ${can && !done ? `<button class="btn" id="sv">Save plan</button><button class="btn pri" id="cmp">Complete production</button>` : ""}${can && done && A.me().role === "admin" ? `<button class="btn" id="reopen">Reopen</button>` : ""}`);
  const f = A.$("#f"), ln = A.$("#ln");
  let use = done ? (m.used || []).map(l => ({ ...l })) : null;
  const bom = () => A.S.boms.find(b => b.id === (f.bom ? f.bom.value : m.bom));
  const drawB = () => { const list = bomsFor(f.fg.value); A.$("#bs").innerHTML = A.SEL("bom", "BOM version *", list.some(b => b.id === m.bom) ? m.bom : (list[0]?.id || ""), list.map(b => [b.id, (b.name || "V1") + " · ₹" + A.inr(bomCost(b)) + "/unit"])); f.bom.onchange = () => { use = null; draw(); }; };
  const plan = () => { const b = bom(), q = +f.qty.value || 0; return (b?.lines || []).map(l => ({ p: l.p, per: +l.q, need: A.n2(+l.q * q) })); };
  const draw = () => { const pl = plan(); if (!use || (!done && use.length !== pl.length)) use = pl.map(l => ({ p: l.p, q: l.need }));
    ln.innerHTML = pl.map((l, i) => { const st = PS(l.p) + (done ? +(use[i]?.q || 0) : 0); return `<tr><td>${A.esc(A.P(l.p).code)}<span class="sub">${A.esc(A.P(l.p).desc || "")}</span></td><td class="num">${l.per}</td><td class="num">${A.qty(l.need)}</td><td class="num">${st < l.need ? `<span class="chip bad">${A.qty(st)}</span>` : A.qty(st)}</td><td><input class="q num" type="number" min="0" step="0.0001" data-i="${i}" value="${A.esc(use[i]?.q ?? l.need)}" ${done ? "disabled" : ""} aria-label="Quantity used"></td></tr>`; }).join("") || '<tr><td colspan="5" class="note">Choose a product with a BOM.</td></tr>'; tot(); };
  const tot = () => { const b = bom(), q = +(done ? f.made.value : f.qty.value) || 0, built = done ? q + (+f.rejected.value || 0) : q, mat = A.n2(use.reduce((a, l) => a + (+l.q || 0) * (+A.P(l.p).buy || 0), 0)), conv = A.n2((+b?.conv || 0) * built);
    A.$("#tot").innerHTML = `<span>Material</span><b>₹${A.inr(mat)}</b><span>Labour & overhead</span><b>₹${A.inr(conv)}</b><span class="g">Cost per unit</span><b class="g">₹${A.inr(q ? (mat + conv) / q : 0)}</b>`; };
  ln.addEventListener("input", e => { const i = +e.target.dataset.i; if (Number.isNaN(i)) return; use[i].q = e.target.value; tot(); });
  f.fg.onchange = () => { use = null; drawB(); draw(); }; f.qty.oninput = () => { if (!done) use = null; draw(); };
  drawB(); draw();
  if (!can || done) f.querySelectorAll("input,select").forEach(x => x.disabled = true);
  const collect = () => ({ ...m, ...A.form(), qty: +f.qty.value, bom: f.bom?.value || m.bom });
  const sv = A.$("#sv"); if (sv) sv.onclick = async () => { if (!f.reportValidity() || !f.bom?.value) { A.$("#er").textContent = f.bom?.value ? "" : "This product has no BOM yet."; return; } await A.put("prod", { ...collect(), status: "Planned" }); A.close(); A.toast("Production order saved"); };
  const cmp = A.$("#cmp"); if (cmp) cmp.onclick = () => { if (!f.reportValidity() || !f.bom?.value) { A.$("#er").textContent = "Choose a product with a BOM."; return; }
    const v = collect(), short = use.filter(l => +l.q > PS(l.p)).map(l => A.P(l.p).code);
    A.open("Complete " + v.no, `<form id="f2" class="form">${A.F("doneDate", "Completed on *", A.today(), "date", "required")}${A.F("made", "Good quantity (passed) *", v.qty, "number", 'min="0" step="1" required')}${A.F("rejected", "Rejected quantity", 0, "number", 'min="0" step="1"')}${A.SEL("upd", "Update product cost rate", "yes", [["yes", "Yes — use this batch’s cost per unit"], ["no", "No — keep the current rate"]])}</form>
      ${short.length ? `<p class="err">Not enough in the production store: ${A.esc(short.join(", "))}. Issue them from the main store first, or completing will make the production store negative.</p>` : ""}<p class="note">Parts come out of the production store. Good units go into the main store for billing; rejected units go into the Rejected store, kept separate and not billable. Their material cost is carried by the good units.</p><div class="err" id="er2"></div>`,
      `<button class="btn" data-x>Back</button><button class="btn pri" id="ok">Complete</button>`);
    A.$("#ok").onclick = async () => { const g = A.$("#f2"); if (!g.reportValidity()) return; const x = Object.fromEntries(new FormData(g)), made = +x.made || 0, rejected = +x.rejected || 0, used = use.filter(l => l.p && +l.q > 0).map(l => ({ p: l.p, q: +l.q }));
      if (made + rejected < 1) { A.$("#er2").textContent = "Enter the good quantity, the rejected quantity, or both."; return; }
      // labour is spent on every unit built (good + rejected); the whole batch cost is spread over the good units
      const b = A.S.boms.find(b => b.id === v.bom), batch = used.reduce((a, l) => a + l.q * (+A.P(l.p).buy || 0), 0) + (+b?.conv || 0) * (made + rejected), cost = made ? A.n2(batch / made) : 0;
      await A.put("prod", { ...v, status: "Completed", doneDate: x.doneDate, made, rejected, used, unitCost: cost });
      if (x.upd === "yes" && made && A.canW("parts")) await A.put("parts", { ...A.P(v.fg), buy: cost });
      A.close(); A.toast(`${A.qty(made)} × ${A.P(v.fg).code} added to the main store` + (rejected ? `, ${A.qty(rejected)} to Rejected` : "")); }; };
  const re = A.$("#reopen"); if (re) re.onclick = () => A.ask("Reopen this order? Its stock movements will be undone until it is completed again.", async () => { await A.put("prod", { ...m, status: "Planned", doneDate: "", made: 0, rejected: 0, used: [] }); A.close(); }, "Reopen");
  const rm = A.$("#rm"); if (rm) rm.onclick = () => A.ask("Delete production order " + m.no + "?", async () => { await A.del("prod", m.id); A.close(); });
}
