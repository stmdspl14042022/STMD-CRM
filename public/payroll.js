// Payroll module: employees, monthly pay runs, payslips, bank file, PF/ESI summary, posting to books.
import { computeSlip, runTotals, PAYROLL_DEFAULTS, EARN, daysIn } from "./payroll-core.js";
import { paymentForm } from "./books.js";

let A;
export function init(app) {
  A = app;
  A.VIEWS.push({ k: "employees", t: "Employees", g: "Payroll", need: "employees" }, { k: "payruns", t: "Pay runs", g: "Payroll", need: "payruns" });
  Object.assign(A.R, { employees: viewEmployees, payruns: viewRuns });
  Object.assign(A.fns, { emp: id => empForm(id ? A.S.employees.find(x => x.id === id) : null), run: id => runForm(A.S.payruns.find(x => x.id === id)), newrun: () => newRun(), prates: () => ratesForm(),
    slip: (k) => { const [rid, eid] = k.split("|"); printSlips(A.S.payruns.find(x => x.id === rid), eid); }, slips: rid => printSlips(A.S.payruns.find(x => x.id === rid)),
    bankfile: rid => bankFile(A.S.payruns.find(x => x.id === rid)), statfile: rid => statFile(A.S.payruns.find(x => x.id === rid)) });
}
const rates = () => ({ ...PAYROLL_DEFAULTS, ...(A.S.settings.payroll || {}) });
const E = id => A.S.employees.find(x => x.id === id) || {};
const monthName = m => new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const gross = e => EARN.reduce((a, [k]) => a + (+e[k] || 0), 0);

function viewEmployees() {
  const rows = A.S.employees.filter(e => A.match(e.code, e.name, e.desig, e.dept)).sort((a, b) => (a.status === "Left") - (b.status === "Left") || String(a.code).localeCompare(String(b.code)));
  return A.head("Employees", `${A.S.employees.filter(e => e.status !== "Left").length} active · monthly salary structure, PF and ESI settings`, A.search("Search name, code…") + `<button class="btn" data-fn="prates">PF / ESI rates</button><button class="btn pri" data-new="employees" data-fn="emp">Add employee</button>`) +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Code</th><th>Name</th><th>Designation</th><th>Joined</th><th class="num">Monthly gross ₹</th><th>PF / ESI</th><th></th></tr></thead><tbody>${rows.map(e => { const s = computeSlip(e, A.today().slice(0, 7), {}, rates());
      return `<tr><td><b>${A.esc(e.code)}</b></td><td>${A.esc(e.name)}${e.status === "Left" ? " " + A.chip("Left") : ""}<span class="sub">${A.esc(e.dept || "")}</span></td><td>${A.esc(e.desig || "")}</td><td>${A.dmy(e.doj)}</td><td class="num">${A.inr(gross(e))}${gross(e) && (+e.basic + (+e.da || 0)) < gross(e) / 2 ? '<span class="sub" style="color:var(--warn)">basic under 50%</span>' : ""}</td><td>${e.pf === "yes" ? "PF" : "–"} / ${s.esiOn ? "ESI" : "–"}</td><td class="num"><button class="btn sm" data-fn="emp" data-arg="${A.esc(e.id)}">Open</button></td></tr>`; }).join("") || A.emptyRow(7, "Add your employees to run payroll.")}</tbody></table></div>`;
}
function empForm(e) {
  const isNew = !e; e = e ? { ...e } : { status: "Active", pf: "yes", pfOn: "capped", eps: "yes", esi: "auto", pt: 0, tds: 0 };
  if (isNew) e.code = "E" + String(A.S.employees.length + 1).padStart(3, "0");
  const ro = !A.canW("employees");
  A.open(isNew ? "Add employee" : e.name, `<div id="ef"><form id="f" class="form">${A.F("code", "Employee code *", e.code, "text", "required")}${A.F("name", "Full name *", e.name, "text", "required")}${A.F("desig", "Designation", e.desig)}${A.F("dept", "Department", e.dept)}
    ${A.F("doj", "Date of joining *", e.doj, "date", "required")}${A.F("dol", "Date of leaving", e.dol, "date")}${A.SEL("status", "Status", e.status, [["Active", "Active"], ["Left", "Left"]])}${A.F("phone", "Mobile", e.phone, "tel")}
    ${A.F("pan", "PAN", e.pan, "text", 'maxlength="10"')}${A.F("uan", "UAN (PF)", e.uan)}${A.F("esic", "ESIC number", e.esic)}${A.F("bank", "Bank name", e.bank)}${A.F("acc", "Bank account no.", e.acc)}${A.F("ifsc", "IFSC", e.ifsc, "text", 'maxlength="11"')}</form>
    <div class="sec">Monthly salary (full month)</div><div class="form" id="sal">${EARN.map(([k, l]) => A.F(k, l + " ₹", e[k], "number", 'step="1" min="0"')).join("")}</div>
    <div class="sec">Statutory</div><div class="form" id="st">${A.SEL("pf", "PF", e.pf, [["yes", "Yes, deduct PF"], ["no", "Not covered"]])}${A.SEL("pfOn", "PF on", e.pfOn, [["capped", "Wages up to ceiling (₹" + rates().pfCeiling.toLocaleString("en-IN") + ")"], ["full", "Full wages (voluntary)"]])}${A.SEL("eps", "Pension (EPS)", e.eps, [["yes", "Member"], ["no", "Not a member (e.g. over 58)"]])}${A.SEL("esi", "ESI", e.esi, [["auto", "Automatic (gross ≤ ₹" + rates().esiLimit.toLocaleString("en-IN") + ")"], ["yes", "Always"], ["no", "Never"]])}${A.F("pt", "Professional tax / month ₹", e.pt, "number", 'min="0"')}${A.F("tds", "Income tax (TDS) / month ₹", e.tds, "number", 'min="0"')}</div>
    <div class="tot" id="tot"></div><p class="note">Uttar Pradesh does not levy professional tax; leave it at 0 for staff there. Work out TDS from each employee’s declared tax regime with your CA.</p></div>`,
    `${!isNew && !ro ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button>${ro ? "" : `<button class="btn pri" id="sv">Save</button>`}`);
  A.$("#dB").querySelectorAll("#sal input,#st input,#st select").forEach(x => x.setAttribute("form", "f"));
  const f = A.$("#f"), read = () => { const v = { ...e, ...Object.fromEntries(new FormData(f)) }; EARN.forEach(([k]) => v[k] = +v[k] || 0); v.pt = +v.pt || 0; v.tds = +v.tds || 0; return v; };
  const tot = () => { const v = read(), s = computeSlip(v, A.today().slice(0, 7), {}, rates());
    A.$("#tot").innerHTML = `<span>Gross</span><b>₹${A.inr(s.gross)}</b><span>Wages for PF / ESI${s.wages > v.basic + v.da ? " (50% rule)" : ""}</span><b>₹${A.inr(s.wages)}</b><span>Employee PF</span><b>₹${A.inr(s.eePF)}</b><span>Employee ESI</span><b>₹${A.inr(s.eeESI)}</b><span class="g">Take-home</span><b class="g">₹${A.inr(s.net)}</b><span>Cost to company</span><b>₹${A.inr(s.ctc)}</b>`; };
  A.$("#ef").addEventListener("input", tot); tot();
  if (ro) { A.$("#dB").querySelectorAll("input,select").forEach(x => x.disabled = true); return; }
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; await A.put("employees", read()); A.close(); A.toast("Employee saved"); };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => { if (A.S.payruns.some(r => (r.lines || []).some(l => l.emp === e.id))) { A.toast("Has pay runs — mark as Left instead"); return; } A.ask("Delete " + e.name + "?", async () => { await A.del("employees", e.id); A.close(); }); };
}
function ratesForm() {
  const r = rates();
  A.open("PF & ESI rates", `<p class="note" style="margin-top:0">Defaults follow the rules in force from 17 Sep 2026 (PF ceiling ₹25,000). Change them here if the government revises them.</p><form id="f" class="form">
    ${A.F("pfRate", "PF rate % (employee & employer)", r.pfRate, "number", 'step="0.01"')}${A.F("pfCeiling", "PF wage ceiling ₹", r.pfCeiling, "number")}${A.F("epsRate", "EPS (employer share) %", r.epsRate, "number", 'step="0.01"')}${A.F("edliRate", "EDLI %", r.edliRate, "number", 'step="0.01"')}${A.F("adminRate", "PF admin charges %", r.adminRate, "number", 'step="0.01"')}
    ${A.F("esiEmp", "ESI employee %", r.esiEmp, "number", 'step="0.01"')}${A.F("esiEr", "ESI employer %", r.esiEr, "number", 'step="0.01"')}${A.F("esiLimit", "ESI gross limit ₹", r.esiLimit, "number")}
    ${A.SEL("wageRule", "Labour Codes 50% wage rule", r.wageRule, [["yes", "Apply: allowances over 50% count as wages"], ["no", "Basic + DA only"]])}</form><p class="note">Confirm the 50% rule treatment for PF with your CA — some employers still apply it only to ESI and gratuity.</p>`,
    `<button class="btn" data-x>Cancel</button><button class="btn pri" id="sv">Save</button>`);
  A.$("#sv").onclick = async () => { const v = A.form(); for (const k in v) if (k !== "wageRule") v[k] = +v[k]; await A.api("settings", { settings: { payroll: v } }); A.S.settings.payroll = v; A.close(); A.toast("Rates saved"); A.render(); };
}

function viewRuns() {
  const rows = A.S.payruns.slice().sort((a, b) => b.month.localeCompare(a.month));
  return A.head("Pay runs", "One run per month: enter leave and changes, approve to post salaries to the books, then pay.", `<button class="btn pri" data-new="payruns" data-fn="newrun">New pay run</button>`) +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Month</th><th class="num">Employees</th><th class="num">Gross ₹</th><th class="num">Deductions ₹</th><th class="num">Net pay ₹</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(r => { const t = r.totals || runTotals((r.lines || []).map(l => ({ slip: l.slip || computeSlip(E(l.emp), r.month, l.inp, rates()) })));
      return `<tr><td><b>${monthName(r.month)}</b></td><td class="num">${(r.lines || []).length}</td><td class="num">${A.inr(t.gross)}</td><td class="num">${A.inr(t.gross - t.net)}</td><td class="num"><b>${A.inr(t.net)}</b></td><td>${A.chip(r.status)}</td><td class="num"><button class="btn sm" data-fn="run" data-arg="${A.esc(r.id)}">Open</button></td></tr>`; }).join("") || A.emptyRow(7, "No pay runs yet.")}</tbody></table></div>`;
}
async function newRun() {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (new Date().getDate() < 20 ? 1 : 0));
  const m = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  A.open("New pay run", `<form id="f" class="form">${A.F("month", "Salary month *", m, "month", "required")}</form><p class="note">Includes everyone active in that month.</p><div class="err" id="er"></div>`, `<button class="btn" data-x>Cancel</button><button class="btn pri" id="sv">Create</button>`);
  A.$("#sv").onclick = async () => { const month = A.form().month; if (A.S.payruns.some(r => r.month === month)) { A.$("#er").textContent = "A pay run for this month already exists."; return; }
    const end = month + "-" + daysIn(month), start = month + "-01";
    const emps = A.S.employees.filter(e => (e.doj || "") <= end && (!e.dol || e.dol >= start));
    if (!emps.length) { A.$("#er").textContent = "No employees active in this month."; return; }
    const lines = emps.map(e => { let lop = 0; if (e.doj > start) lop += +e.doj.slice(8) - 1; if (e.dol && e.dol < end) lop += daysIn(month) - +e.dol.slice(8); return { emp: e.id, inp: { lop, tds: +e.tds || 0, pt: +e.pt || 0 } }; });
    const r = await A.put("payruns", { month, status: "Draft", lines }); A.close(); runForm(r); };
}
function runForm(r) {
  r = JSON.parse(JSON.stringify(r)); const draft = r.status === "Draft" && A.canW("payruns"), R = rates();
  const calcAll = () => r.lines.forEach(l => l.slip = computeSlip(E(l.emp), r.month, l.inp, R));
  const cols = [["lop", "LOP days"], ["bonus", "Bonus"], ["arrears", "Arrears"], ["advance", "Advance recovery"], ["otherDed", "Other deduction"], ["tds", "TDS"], ["pt", "PT"]];
  A.open("Pay run · " + monthName(r.month), `<div class="scroll"><table class="lines"><thead><tr><th>Employee</th>${cols.map(c => `<th class="num">${c[1]}</th>`).join("")}<th class="num">Gross</th><th class="num">PF</th><th class="num">ESI</th><th class="num">Net pay</th><th></th></tr></thead><tbody id="ln"></tbody></table></div><div class="tot" id="tot"></div><div class="err" id="er"></div>`,
    `${draft ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button><button class="btn" data-fn="slips" data-arg="${A.esc(r.id)}">Payslips</button>${r.status !== "Draft" ? `<button class="btn" data-fn="bankfile" data-arg="${A.esc(r.id)}">Bank file</button><button class="btn" data-fn="statfile" data-arg="${A.esc(r.id)}">PF / ESI summary</button>` : ""}
    ${draft ? `<button class="btn" id="sv">Save draft</button><button class="btn pri" id="apr">Approve & post</button>` : ""}${r.status === "Approved" && A.canW("payments") ? `<button class="btn pri" id="pay">Pay salaries</button>` : ""}${r.status === "Approved" && A.me().role === "admin" ? `<button class="btn" id="reopen">Reopen</button>` : ""}`);
  const ln = A.$("#ln");
  const draw = () => { calcAll(); ln.innerHTML = r.lines.map((l, i) => { const e = E(l.emp), s = l.slip; return `<tr><td style="min-width:160px"><b>${A.esc(e.name || "?")}</b><span class="sub">${A.esc(e.code || "")} · ${s.paid}/${s.days} days</span></td>${cols.map(([k]) => `<td><input class="r num" style="width:90px" type="number" min="0" data-i="${i}" data-k="${k}" value="${A.esc(l.inp[k] ?? "")}" ${draft ? "" : "disabled"} aria-label="${k}"></td>`).join("")}<td class="num">${A.inr(s.gross)}</td><td class="num">${A.inr(s.eePF)}</td><td class="num">${A.inr(s.eeESI)}</td><td class="num"><b>${A.inr(s.net)}</b></td><td><button class="btn sm" data-fn="slip" data-arg="${A.esc(r.id)}|${A.esc(l.emp)}">Slip</button></td></tr>`; }).join(""); tot(); };
  const tot = () => { calcAll(); const t = runTotals(r.lines); A.$("#tot").innerHTML = `<span>Gross salaries</span><b>₹${A.inr(t.gross)}</b><span>Employee PF + ESI</span><b>₹${A.inr(t.eePF + t.eeESI)}</b><span>TDS + PT + recoveries</span><b>₹${A.inr(t.tds + t.pt + t.adv)}</b><span class="g">Net pay</span><b class="g">₹${A.inr(t.net)}</b><span>Employer PF + EDLI + admin</span><b>₹${A.inr(t.erPF)}</b><span>Employer ESI</span><b>₹${A.inr(t.erESI)}</b>`;
    r.lines.forEach((l, i) => { const row = ln.rows[i]; if (row) { const c = row.cells, n = cols.length; c[n + 1].textContent = A.inr(l.slip.gross); c[n + 2].textContent = A.inr(l.slip.eePF); c[n + 3].textContent = A.inr(l.slip.eeESI); c[n + 4].innerHTML = "<b>" + A.inr(l.slip.net) + "</b>"; } }); };
  ln.addEventListener("input", e => { const t = e.target, i = +t.dataset.i; if (!t.dataset.k) return; r.lines[i].inp[t.dataset.k] = t.value === "" ? undefined : +t.value; tot(); });
  draw();
  const save = async status => { calcAll(); const lines = r.lines.map(l => ({ emp: l.emp, inp: l.inp, slip: l.slip, name: E(l.emp).name, code: E(l.emp).code })); const doc = { ...r, lines, status, totals: runTotals(lines) };
    if (status === "Approved") { doc.postDate = r.month + "-" + daysIn(r.month); doc.apprBy = A.me().username; }
    const s = await A.put("payruns", doc); return s; };
  const sv = A.$("#sv"); if (sv) sv.onclick = async () => { await save("Draft"); A.close(); A.toast("Draft saved"); };
  const apr = A.$("#apr"); if (apr) apr.onclick = () => A.ask(`Approve ${monthName(r.month)} salaries? This posts them to the books and locks the figures.`, async () => { await save("Approved"); A.close(); A.toast("Approved and posted to books"); }, "Approve");
  const re = A.$("#reopen"); if (re) re.onclick = async () => { await A.put("payruns", { ...r, status: "Draft" }); A.close(); A.toast("Reopened as draft"); };
  const pay = A.$("#pay"); if (pay) pay.onclick = () => { const t = r.totals; paymentForm(null, { kind: "account", to: "salary-payable", payee: "Salaries " + monthName(r.month), taxable: t.net, gst: 0, notes: "Net salaries for " + monthName(r.month), after: async () => { await A.put("payruns", { ...A.S.payruns.find(x => x.id === r.id), status: "Paid" }); A.toast("Pay run marked paid"); } }); };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => A.ask("Delete this draft pay run?", async () => { await A.del("payruns", r.id); A.close(); });
}
function printSlips(r, only) {
  const lines = (r.lines || []).filter(l => !only || l.emp === only), st = A.S.settings;
  const slip = l => { const e = E(l.emp), s = l.slip || computeSlip(e, r.month, l.inp, rates()), E2 = [...EARN.filter(([k]) => s.earn[k]).map(([k, n]) => [n, s.earn[k]]), ...(s.bonus ? [["Bonus", s.bonus]] : []), ...(s.arrears ? [["Arrears", s.arrears]] : [])], D = [["Provident fund", s.eePF], ["ESI", s.eeESI], ["Professional tax", s.pt], ["Income tax (TDS)", s.tds], ["Advance recovery", s.adv], ["Other deductions", s.other]].filter(x => x[1]);
    const n = Math.max(E2.length, D.length);
    return `<div class="slip"><table class="h"><tr><td style="width:70px"><img src="${A.logo}" width="60" alt=""></td><td><b style="font-size:15px;color:#0b2f7a">${A.esc(A.CO.name)}</b><br>${A.esc(A.CO.a1)}, ${A.esc(A.CO.loc)} – ${A.CO.pin}</td><td style="text-align:right"><b>Payslip</b><br>${monthName(r.month)}</td></tr></table>
      <table class="g"><tr><td>Employee</td><td><b>${A.esc(e.name || l.name)}</b> (${A.esc(e.code || l.code)})</td><td>Designation</td><td>${A.esc(e.desig || "")}</td></tr><tr><td>PAN</td><td>${A.esc(e.pan || "")}</td><td>UAN</td><td>${A.esc(e.uan || "")}</td></tr><tr><td>Days paid</td><td>${s.paid} of ${s.days}</td><td>Bank a/c</td><td>${A.esc(e.acc ? "xxxx" + String(e.acc).slice(-4) : "")}</td></tr></table>
      <table class="g"><tr><th>Earnings</th><th class="r">₹</th><th>Deductions</th><th class="r">₹</th></tr>${[...Array(n)].map((_, i) => `<tr><td>${E2[i] ? A.esc(E2[i][0]) : ""}</td><td class="r">${E2[i] ? A.inr(E2[i][1]) : ""}</td><td>${D[i] ? D[i][0] : ""}</td><td class="r">${D[i] ? A.inr(D[i][1]) : ""}</td></tr>`).join("")}
      <tr><th>Gross earnings</th><th class="r">${A.inr(s.gross)}</th><th>Total deductions</th><th class="r">${A.inr(s.ded)}</th></tr></table>
      <p style="font-size:14px"><b>Net pay: ₹${A.inr(s.net)}</b> (Rupees ${A.words(Math.round(s.net))} Only)</p><p style="font-size:10px;color:#555">Employer contributions: PF ₹${A.inr(s.erPF)}, EDLI & admin ₹${A.inr(s.edli + s.admin)}, ESI ₹${A.inr(s.erESI)}. Computer-generated payslip; no signature needed.</p></div>`; };
  A.printHTML(`<!DOCTYPE html><html><meta charset="utf-8"><title>Payslips ${r.month}</title><style>body{font:12px Arial;margin:16px}table{width:100%;border-collapse:collapse;margin-bottom:8px}.g td,.g th{border:1px solid #999;padding:4px 6px;text-align:left}.r{text-align:right!important}.h td{border:0;padding:0 0 8px}.slip{page-break-after:always;max-width:720px;margin:auto}</style><body>${lines.map(slip).join("")}</body></html>`);
}
function bankFile(r) {
  const q = v => { v = String(v ?? ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const rows = [["Employee code", "Name", "Account number", "IFSC", "Amount", "Narration"], ...(r.lines || []).map(l => { const e = E(l.emp); return [e.code, e.name, e.acc, e.ifsc, (l.slip || {}).net, "Salary " + r.month]; })];
  A.save(`Salary_bank_${r.month}.csv`, rows.map(x => x.map(q).join(",")).join("\n"));
}
function statFile(r) {
  const q = v => { v = String(v ?? ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const rows = [["UAN", "ESIC no.", "Name", "Gross", "PF/ESI wages", "EPF wages", "EPS wages", "EDLI wages", "Employee PF", "Employer EPS", "Employer EPF", "EDLI", "Admin", "NCP days", "ESI employee", "ESI employer"],
    ...(r.lines || []).map(l => { const e = E(l.emp), s = l.slip || {}, R = rates(), w = e.pf === "yes" ? (e.pfOn === "full" ? s.wages : Math.min(s.wages, R.pfCeiling)) : 0, cw = e.pf === "yes" ? Math.min(s.wages, R.pfCeiling) : 0;
      return [e.uan, e.esic, e.name, s.gross, s.wages, w, e.eps === "no" ? 0 : cw, cw, s.eePF, s.eps, s.erEPF, s.edli, s.admin, s.lop, s.eeESI, s.erESI]; })];
  A.save(`PF_ESI_${r.month}.csv`, rows.map(x => x.map(q).join(",")).join("\n"));
}
