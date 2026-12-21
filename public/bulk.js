// Excel bulk upload / download for the master and order screens.
// Each screen gets two buttons: "Excel download" (current records in the upload format, or a blank template)
// and "Excel upload" (read the sheet, check every row, show a preview with errors, then save in one go).
import { readSheet, toISO, toNum } from "./xlsx-lite.js";
import { EARN } from "./payroll-core.js";

let A;
const S = () => A.S;
const up = s => String(s ?? "").trim().toUpperCase();
const str = s => (s == null ? "" : String(s).trim());
const norm = s => String(s).toLowerCase().replace(/[*₹().%/–-]/g, " ").replace(/\s+/g, " ").trim();
const pick = (v, list, def) => { const s = str(v).toLowerCase(); if (!s) return def; const m = list.find(([k, ...al]) => [k, ...al].some(a => a.toLowerCase() === s)); return m ? m[0] : undefined; };
const STATE = v => { if (v == null || v === "") return ""; let s = str(v); if (/^\d{1,2}$/.test(s)) return s.padStart(2, "0"); const hit = Object.entries(A.STATES).find(([, n]) => n.toLowerCase() === s.toLowerCase()); return hit ? hit[0] : s.slice(0, 2); };
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const partBy = code => S().parts.find(p => p.code === up(code));
const partyBy = (v, type) => { const s = up(v); if (!s) return null; const ok = p => !type || p.type === type || p.type === "Both";
  return S().parties.find(p => ok(p) && p.gstin && up(p.gstin) === s) || S().parties.find(p => ok(p) && up(p.name) === s); };

/* ---------- column specs: [key, header, required?, note] ---------- */
const PARTS = {
  col: "parts", title: "Parts", file: "STMD_parts",
  cols: [["code", "Part code", 1], ["desc", "Description", 1], ["kind", "Type", 0, "Component / Patch board / Finished"], ["cat", "Category"], ["make", "Make / brand"], ["pkg", "Package"],
    ["hsn", "HSN code", 1, "4–8 digits"], ["gst", "GST rate %", 0, "0, 5, 12, 18 or 28 (default 18)"], ["uom", "Unit", 0, "NOS, PCS, REL, KGS, MTR (default NOS)"], ["buy", "Purchase rate ₹"], ["usd", "USD rate"], ["sell", "Selling rate ₹"],
    ["opening", "Opening stock – main store"], ["openProd", "Opening stock – production store"], ["reorder", "Reorder level"], ["defStore", "Default store", 0, "MAIN or PROD"], ["loc", "Bin / location"], ["notes", "Notes"]],
  rows: () => S().parts.slice().sort((a, b) => String(a.code).localeCompare(String(b.code))).map(p => ({ ...p, defStore: p.defStore || "MAIN" })),
  build(rows) {
    const seen = new Set(); const out = [];
    for (const r of rows) {
      const e = []; const code = up(r.code);
      if (!code) e.push("Part code is empty"); else if (seen.has(code)) e.push("Part code repeats in the sheet"); seen.add(code);
      if (!str(r.desc)) e.push("Description is empty");
      const hsn = str(r.hsn).replace(/\.0$/, ""); if (!/^\d{4,8}$/.test(hsn)) e.push("HSN must be 4–8 digits");
      const kind = pick(r.kind, [["Component", "component", "bought in"], ["Patch board", "patch board", "pcb", "smt"], ["Finished", "finished", "finished good", "fg"]], "Component"); if (!kind) e.push("Type must be Component, Patch board or Finished");
      let gst = r.gst == null || r.gst === "" ? 18 : toNum(String(r.gst).replace("%", "")); if (gst > 0 && gst < 1) gst = Math.round(gst * 100); if (![0, 5, 12, 18, 28].includes(gst)) e.push("GST rate must be 0, 5, 12, 18 or 28");
      const uom = up(r.uom) || "NOS"; const ds = up(r.defStore) || (kind === "Patch board" ? "PROD" : "MAIN"); if (!["MAIN", "PROD"].includes(ds)) e.push("Default store must be MAIN or PROD");
      const old = partBy(code);
      const doc = { ...(old || {}), code, desc: str(r.desc), kind, cat: str(r.cat), make: str(r.make), pkg: str(r.pkg), hsn, gst, uom, buy: toNum(r.buy), usd: toNum(r.usd), sell: toNum(r.sell),
        opening: toNum(r.opening), openProd: toNum(r.openProd), reorder: toNum(r.reorder), defStore: ds, loc: str(r.loc), notes: str(r.notes) };
      out.push({ row: r._row, label: code + " — " + str(r.desc), isNew: !old, errors: e, doc });
    }
    return out;
  }
};

const PARTIES = {
  col: "parties", title: "Customers & vendors", file: "STMD_customers_vendors",
  cols: [["type", "Type", 1, "Customer / Vendor / Both"], ["name", "Legal name", 1], ["gstin", "GSTIN", 0, "15 characters; blank if unregistered"], ["st", "State code", 1, "2-digit GST state code, 96 = foreign"],
    ["a1", "Address line 1", 1], ["a2", "Address line 2"], ["city", "City", 1], ["pin", "PIN code", 1, "6 digits (000000 for foreign)"], ["contact", "Contact person"], ["phone", "Phone"], ["email", "Email"], ["terms", "Payment terms", 0, "e.g. 30 days"]],
  rows: () => S().parties.slice().sort((a, b) => String(a.name).localeCompare(String(b.name))),
  build(rows) {
    const seen = new Set(); const out = [];
    for (const r of rows) {
      const e = []; const name = str(r.name), gstin = up(r.gstin);
      const type = pick(r.type, [["Customer", "customer"], ["Vendor", "vendor", "supplier"], ["Both", "both", "customer & vendor", "customer and vendor"]], "Customer"); if (!type) e.push("Type must be Customer, Vendor or Both");
      if (!name) e.push("Legal name is empty");
      if (gstin && !GSTIN_RE.test(gstin)) e.push("GSTIN is not valid");
      let st = STATE(r.st) || (gstin ? gstin.slice(0, 2) : ""); if (!A.STATES[st]) e.push("State code is not valid");
      if (gstin && st && gstin.slice(0, 2) !== st) e.push("State code doesn’t match the GSTIN");
      if (!str(r.a1)) e.push("Address line 1 is empty");
      if (str(r.city).length < 3) e.push("City needs 3+ letters");
      const pin = str(r.pin).replace(/\.0$/, ""); if (!/^\d{6}$/.test(pin)) e.push("PIN code must be 6 digits");
      const k = gstin || up(name); if (k && seen.has(k)) e.push("Same party appears twice in the sheet"); seen.add(k);
      const old = (gstin && S().parties.find(p => up(p.gstin) === gstin)) || S().parties.find(p => up(p.name) === up(name) && (!gstin || !p.gstin));
      const doc = { ...(old || {}), type, name, gstin, st, a1: str(r.a1), a2: str(r.a2), city: str(r.city), pin, contact: str(r.contact), phone: str(r.phone).replace(/\.0$/, ""), email: str(r.email), terms: str(r.terms) };
      out.push({ row: r._row, label: name + (gstin ? " · " + gstin : ""), isNew: !old, errors: e, doc });
    }
    return out;
  }
};

const EMPLOYEES = {
  col: "employees", title: "Employees", file: "STMD_employees",
  cols: [["code", "Employee code", 1, "E001, E002…"], ["name", "Full name", 1], ["desig", "Designation"], ["dept", "Department"], ["doj", "Date of joining", 1, "DD-MM-YYYY", "date"], ["dol", "Date of leaving", 0, "DD-MM-YYYY", "date"],
    ["status", "Status", 0, "Active / Left"], ["phone", "Mobile"], ["pan", "PAN"], ["uan", "UAN (PF)"], ["esic", "ESIC number"], ["bank", "Bank name"], ["acc", "Bank account no."], ["ifsc", "IFSC"],
    ...EARN.map(([k, l]) => [k, l + " ₹"]), ["pf", "PF", 0, "yes / no"], ["pfOn", "PF on", 0, "capped / full"], ["eps", "Pension (EPS)", 0, "yes / no"], ["esi", "ESI", 0, "auto / yes / no"],
    ["pt", "Professional tax / month ₹"], ["tds", "Income tax (TDS) / month ₹"]],
  rows: () => S().employees.slice().sort((a, b) => String(a.code).localeCompare(String(b.code))),
  build(rows) {
    const seen = new Set(); const out = [];
    for (const r of rows) {
      const e = []; const code = up(r.code);
      if (!code) e.push("Employee code is empty"); else if (seen.has(code)) e.push("Employee code repeats in the sheet"); seen.add(code);
      if (!str(r.name)) e.push("Full name is empty");
      const doj = toISO(r.doj); if (!doj) e.push("Date of joining is missing or not a date");
      const dol = r.dol ? toISO(r.dol) : ""; if (r.dol && !dol) e.push("Date of leaving is not a date");
      const status = pick(r.status, [["Active", "active"], ["Left", "left", "inactive"]], dol ? "Left" : "Active");
      const yn = (v, k) => { const x = pick(v, [["yes", "y", "true"], ["no", "n", "false"]], "yes"); if (!x) e.push(k + " must be yes or no"); return x; };
      const pf = yn(r.pf, "PF"), eps = yn(r.eps, "Pension (EPS)"), pfOn = pick(r.pfOn, [["capped"], ["full"]], "capped"), esi = pick(r.esi, [["auto"], ["yes"], ["no"]], "auto");
      if (!pfOn) e.push("PF on must be capped or full"); if (!esi) e.push("ESI must be auto, yes or no");
      const pan = up(r.pan); if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) e.push("PAN is not valid");
      const ifsc = up(r.ifsc); if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) e.push("IFSC is not valid");
      const old = S().employees.find(x => up(x.code) === code);
      const doc = { ...(old || { status: "Active" }), code, name: str(r.name), desig: str(r.desig), dept: str(r.dept), doj, dol: dol || "", status, phone: str(r.phone).replace(/\.0$/, ""), pan, uan: str(r.uan).replace(/\.0$/, ""), esic: str(r.esic).replace(/\.0$/, ""),
        bank: str(r.bank), acc: str(r.acc).replace(/\.0$/, ""), ifsc, pf, pfOn, eps, esi, pt: toNum(r.pt), tds: toNum(r.tds) };
      EARN.forEach(([k]) => doc[k] = toNum(r[k]));
      out.push({ row: r._row, label: code + " — " + str(r.name), isNew: !old, errors: e, doc });
    }
    return out;
  }
};

const BOMS = {
  col: "boms", title: "Bills of materials", file: "STMD_BOMs", grouped: true,
  cols: [["fg", "Item made (part code)", 1, "Finished good or patch board code"], ["name", "Version", 0, "default V1"], ["conv", "Labour / SMT charge per unit ₹"], ["active", "Status", 0, "Active / Inactive"],
    ["p", "Component code", 1], ["q", "Qty per unit", 1]],
  rows: () => S().boms.flatMap(b => b.lines.map(l => ({ fg: A.P(b.fg).code, name: b.name || "V1", conv: b.conv || 0, active: b.active === false ? "Inactive" : "Active", p: A.P(l.p).code, q: l.q }))),
  build(rows) {
    const groups = new Map();
    for (const r of rows) { const k = up(r.fg) + "|" + (str(r.name) || "V1"); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    const out = [];
    for (const [k, rs] of groups) {
      const e = []; const [fgc, name] = k.split("|"); const fg = partBy(fgc), h = rs[0];
      if (!fgc) e.push("Item made is empty"); else if (!fg) e.push("Item made " + fgc + " is not in Parts Master"); else if (!["Finished", "Patch board"].includes(fg.kind)) e.push(fgc + " is not a Finished good or Patch board");
      const lines = [];
      for (const r of rs) { const p = partBy(r.p), q = toNum(r.q);
        if (!p) e.push(`Row ${r._row}: component ${str(r.p) || "(empty)"} is not in Parts Master`); else if (fg && p.id === fg.id) e.push(`Row ${r._row}: an item can’t be its own component`);
        if (!(q > 0)) e.push(`Row ${r._row}: qty per unit must be more than 0`);
        if (p && q > 0) { const l = lines.find(x => x.p === p.id); if (l) l.q += q; else lines.push({ p: p.id, q }); } }
      const old = fg && S().boms.find(b => b.fg === fg.id && (b.name || "V1") === name);
      const doc = { ...(old || {}), fg: fg?.id, name, conv: toNum(rs.find(r => r.conv != null && r.conv !== "")?.conv ?? old?.conv), active: pick(h.active, [["Active", "yes", "active"], ["Inactive", "no", "inactive"]], "Active") !== "Inactive", lines };
      out.push({ row: rs.map(r => r._row).join(", "), label: `${fgc} · ${name} · ${lines.length} components`, isNew: !old, errors: e, doc });
    }
    return out;
  }
};

const order = (col, type, title, file, refL, dueL) => ({
  col, title, file, grouped: true,
  cols: [["no", col === "po" ? "PO number" : "Order number", 0, "Blank = next number automatically; same number on several rows = one order"], ["date", "Date", 1, "DD-MM-YYYY", "date"],
    ["party", type, 1, type + " name or GSTIN, as in Customers & vendors"], ["ref", refL], ...(col === "po" ? [["loc", "Deliver to", 0, "MAIN or PROD"]] : []), ["due", dueL, 0, "DD-MM-YYYY", "date"],
    ["p", "Part code", 1], ["q", "Qty", 1], ["r", "Rate ₹"], ["notes", "Notes"]],
  rows: () => S()[col].filter(d => d.status !== "Cancelled").flatMap(d => d.lines.map(l => ({ no: d.no, date: d.date, party: A.PT(d.party).name, ref: d.ref, loc: d.loc || "MAIN", due: d.due, p: A.P(l.p).code, q: l.q, r: l.r, notes: d.notes }))),
  build(rows) {
    const groups = new Map();
    for (const r of rows) { const k = str(r.no) ? "N|" + up(r.no) : "A|" + up(r.party) + "|" + toISO(r.date) + "|" + up(r.ref); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    const pre = col === "po" ? "PO" : "SO", next = {}; const out = [];
    for (const [k, rs] of groups) {
      const e = [], h = rs[0], date = toISO(h.date), party = partyBy(h.party, type);
      if (!date) e.push("Date is missing or not a date");
      if (!party) e.push(`${type} “${str(h.party)}” is not in Customers & vendors`);
      let no = str(h.no);
      if (no && S()[col].some(x => up(x.no) === up(no))) e.push("Number " + no + " already exists in the app");
      if (!no && date) { const f = A.fy(date); if (next[f] == null) { const m = new RegExp("^" + pre + "/" + f + "/(\\d+)$"); next[f] = S()[col].reduce((a, d) => { const x = m.exec(d.no || ""); return x ? Math.max(a, +x[1]) : a; }, 0); }
        no = pre + "/" + f + "/" + String(++next[f]).padStart(4, "0"); }
      const lines = [];
      for (const r of rs) { const p = partBy(r.p), q = toNum(r.q); if (!p) e.push(`Row ${r._row}: part ${str(r.p) || "(empty)"} is not in Parts Master`); if (!(q > 0)) e.push(`Row ${r._row}: qty must be more than 0`);
        if (p && q > 0) lines.push({ p: p.id, q, r: r.r == null || r.r === "" ? +(col === "po" ? p.buy : p.sell) || 0 : toNum(r.r) }); }
      const loc = up(h.loc) || "MAIN"; if (col === "po" && !["MAIN", "PROD"].includes(loc)) e.push("Deliver to must be MAIN or PROD");
      const doc = { no, date, party: party?.id, ref: str(h.ref), due: toISO(h.due) || "", notes: str(h.notes), lines, ...(col === "po" ? { loc } : {}) };
      out.push({ row: rs.map(r => r._row).join(", "), label: `${no} · ${party?.name || str(h.party)} · ${lines.length} items`, isNew: true, errors: e, doc });
    }
    return out;
  }
});

/* shared: next running number for a document type, counting numbers already given in this upload */
function numberer(col, pre) { const next = {}; return date => { const f = A.fy(date); if (next[f] == null) { const m = new RegExp("^" + pre + "/" + f + "/(\\d+)$"); next[f] = S()[col].reduce((a, d) => { const x = m.exec(d.no || ""); return x ? Math.max(a, +x[1]) : a; }, 0); } return pre + "/" + f + "/" + String(++next[f]).padStart(4, "0"); }; }
const groupBy = (rows, key) => { const g = new Map(); for (const r of rows) { const k = key(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); } return g; };
const docLines = (rs, e, rateOf) => { const lines = []; for (const r of rs) { const p = partBy(r.p), q = toNum(r.q);
  if (!p) e.push(`Row ${r._row}: part ${str(r.p) || "(empty)"} is not in Parts Master`); if (!(q > 0)) e.push(`Row ${r._row}: qty must be more than 0`);
  const rate = r.r == null || r.r === "" ? rateOf(p) : toNum(r.r); if (p && !(rate >= 0)) e.push(`Row ${r._row}: rate is not a number`);
  if (p && q > 0) lines.push({ p: p.id, q, r: rate || 0, ...(str(r.u) && toNum(r.u) >= 0 ? { u: toNum(r.u) } : {}) }); } return lines; };

const PURCHASE = {
  col: "grn", title: "Purchase invoices", file: "STMD_purchase_invoices", grouped: true,
  cols: [["kind", "Invoice type", 1, "Purchase (domestic) or Import"], ["ref", "Vendor invoice no.", 1, "Same number + vendor on several rows = one invoice"], ["date", "Invoice date", 1, "DD-MM-YYYY", "date"],
    ["party", "Vendor", 1, "Name or GSTIN, as in Customers & vendors"], ["po", "Against PO number"], ["loc", "Receive into", 0, "MAIN or PROD (blank = MAIN)"], ["no", "Goods receipt number", 0, "Blank = next number"],
    ["boe", "BOE number", 0, "Imports only"], ["boeDt", "BOE date", 0, "DD-MM-YYYY", "date"], ["ewb", "E-way bill number"], ["ewbDt", "E-way bill date", 0, "DD-MM-YYYY", "date"],
    ["cur", "Currency", 0, "Imports: USD, EUR, CNY… (blank = USD)"], ["fx", "Exchange rate ₹", 0, "Imports: ₹ per 1 unit of the currency"],
    ["p", "Part code", 1], ["q", "Qty", 1], ["u", "Rate in currency", 0, "Imports: rate in USD etc.; Rate ₹ is worked out from the exchange rate if blank"], ["r", "Rate ₹", 0, "Before GST; for imports the landed rate in ₹"], ["notes", "Notes"]],
  rows: () => S().grn.flatMap(d => d.lines.map(l => ({ kind: d.kind || "Purchase", ref: d.ref, date: d.date, party: A.PT(d.party).name, po: d.po ? (S().po.find(x => x.id === d.po) || {}).no : "", loc: d.loc || "MAIN", no: d.no, boe: d.boe, boeDt: d.boeDt, ewb: d.ewb, ewbDt: d.ewbDt, cur: d.kind === "Import" ? d.cur : "", fx: d.kind === "Import" ? d.fx : "", p: A.P(l.p).code, q: l.q, u: l.u, r: l.r, notes: d.notes }))),
  build(rows) {
    const num = numberer("grn", "GRN"), out = [], seenNo = new Set();
    for (const [, rs] of groupBy(rows, r => up(r.party) + "|" + up(r.ref) + "|" + (up(r.ref) ? "" : r._row))) {
      const e = [], w = [], h = rs[0], date = toISO(h.date), party = partyBy(h.party, "Vendor");
      const kind = pick(h.kind, [["Purchase", "purchase", "domestic"], ["Import", "import"]], "Purchase"); if (!kind) e.push("Invoice type must be Purchase or Import");
      if (!str(h.ref)) e.push("Vendor invoice no. is empty");
      if (!date) e.push("Invoice date is missing or not a date");
      if (!party) e.push(`Vendor “${str(h.party)}” is not in Customers & vendors`);
      if (party && str(h.ref) && S().grn.some(g => g.party === party.id && up(g.ref) === up(h.ref))) e.push("This vendor invoice is already in Incoming");
      let po = null; if (str(h.po)) { po = S().po.find(x => up(x.no) === up(h.po)); if (!po) e.push("PO " + str(h.po) + " not found"); else if (party && po.party !== party.id) e.push("PO " + po.no + " is for another vendor"); }
      const loc = up(h.loc) || (po?.loc) || "MAIN"; if (!["MAIN", "PROD"].includes(loc)) e.push("Receive into must be MAIN or PROD");
      let no = str(h.no); if (no && (S().grn.some(x => up(x.no) === up(no)) || seenNo.has(up(no)))) e.push("Goods receipt number " + no + " is already used");
      if (!no && date && !e.length) no = num(date); seenNo.add(up(no));
      const imp = kind === "Import", cur = imp ? (up(h.cur) || "USD") : "INR", fx = imp ? toNum(h.fx) : 0;
      if (imp && str(h.fx) && !(fx > 0)) e.push("Exchange rate is not a number");
      for (const r of rs) if (str(r.u)) { if (!imp) w.push(`Row ${r._row}: rate in currency is only used for imports`); else if (!(toNum(r.u) >= 0)) e.push(`Row ${r._row}: rate in currency is not a number`); else if (r.r == null || r.r === "") { if (fx > 0) r.r = Math.round(toNum(r.u) * fx * 1e4) / 1e4; else e.push(`Row ${r._row}: give Rate ₹ or an exchange rate`); } }
      const lines = docLines(rs, e, p => +p.buy || 0);
      if (po) for (const l of lines) if (!po.lines.some(x => x.p === l.p)) w.push(A.P(l.p).code + " is not on PO " + po.no);
      const doc = { no, date, party: party?.id, ref: str(h.ref), po: po?.id || "", loc, kind, notes: str(h.notes), lines, boe: imp ? str(h.boe) : "", boeDt: imp ? (toISO(h.boeDt) || "") : "", ewb: str(h.ewb), ewbDt: toISO(h.ewbDt) || "", cur, fx: fx || "" };
      const val = lines.reduce((a, l) => a + l.q * l.r, 0);
      out.push({ row: rs.map(r => r._row).join(", "), label: `${kind} · ${str(h.ref)} · ${party?.name || str(h.party)} · ${lines.length} items · ₹${A.inr(val)}`, isNew: true, errors: e, warn: w, doc });
    }
    return out;
  }
};

const SALES = {
  col: "inv", title: "Sales invoices", file: "STMD_sales_invoices", grouped: true,
  cols: [["no", "Invoice number", 0, "Blank = next number; same number on several rows = one invoice"], ["date", "Invoice date", 1, "DD-MM-YYYY", "date"], ["party", "Customer", 1, "Name or GSTIN, as in Customers & vendors"],
    ["ref", "Customer PO ref."], ["so", "Against customer order", 0, "Our order number, e.g. SO/26-27/0001"], ["payTerms", "Payment terms", 0, "Blank = customer's terms"], ["shipTo", "Ship to (if different)", 0, "Name or GSTIN"],
    ["p", "Part code", 1], ["q", "Qty", 1], ["r", "Rate ₹", 1, "Before GST"], ["freight", "Freight ₹", 0, "Before GST, once per invoice (first row)"], ["veh", "Vehicle number"], ["tname", "Transporter name"], ["tid", "Transporter GSTIN / ID"], ["dist", "Distance km", 0, "0 = from PIN codes"],
    ["irn", "IRN (if already generated)", 0, "Only for e-invoices made outside the app"], ["ack", "Ack number"], ["ackDt", "Ack date"], ["ewb", "E-way bill number"], ["notes", "Notes"]],
  rows: () => S().inv.filter(d => d.status !== "Cancelled").flatMap(d => d.lines.map(l => ({ no: d.no, date: d.date, party: A.PT(d.party).name, ref: d.ref, so: d.so ? (S().so.find(x => x.id === d.so) || {}).no : "", payTerms: d.payTerms, shipTo: d.shipTo ? A.PT(d.shipTo).name : "",
    p: A.P(l.p).code, q: l.q, r: l.r, freight: l === d.lines[0] ? d.freight || "" : "", veh: d.tr?.veh, tname: d.tr?.tname, tid: d.tr?.tid, dist: d.tr?.dist, irn: d.irn, ack: d.ack, ackDt: d.ackDt, ewb: d.ewb, notes: d.notes }))),
  build(rows) {
    const num = numberer("inv", "ST"), out = [], use = {};
    for (const [, rs] of groupBy(rows, r => str(r.no) ? "N|" + up(r.no) : "A|" + up(r.party) + "|" + toISO(r.date) + "|" + up(r.ref))) {
      const e = [], w = [], h = rs[0], date = toISO(h.date), party = partyBy(h.party, "Customer");
      if (!date) e.push("Invoice date is missing or not a date");
      if (!party) e.push(`Customer “${str(h.party)}” is not in Customers & vendors`);
      let no = str(h.no); if (no && S().inv.some(x => up(x.no) === up(no))) e.push("Invoice number " + no + " already exists in the app");
      if (no && no.length > 16) e.push("Invoice number can be at most 16 characters");
      let so = null; if (str(h.so)) { so = S().so.find(x => up(x.no) === up(h.so)); if (!so) e.push("Customer order " + str(h.so) + " not found"); else if (party && so.party !== party.id) e.push("Order " + so.no + " is for another customer"); }
      let ship = null; if (str(h.shipTo)) { ship = partyBy(h.shipTo); if (!ship) e.push(`Ship-to “${str(h.shipTo)}” is not in Customers & vendors`); }
      const irn = str(h.irn).toLowerCase(); if (irn && !/^[0-9a-f]{64}$/.test(irn)) e.push("IRN must be 64 characters (0-9, a-f)"); if (irn && !str(h.ack)) e.push("Enter the Ack number with the IRN");
      const ewb = str(h.ewb).replace(/\.0$/, ""); if (ewb && !/^\d{12}$/.test(ewb)) e.push("E-way bill number must be 12 digits");
      const lines = docLines(rs, e, p => +p.sell || 0);
      for (const l of lines) { use[l.p] = (use[l.p] || 0) + l.q; if (use[l.p] > A.stockOf(l.p)) w.push(`Not enough stock for ${A.P(l.p).code} (${A.qty(A.stockOf(l.p))} free)`); }
      if (!no && date && !e.length) no = num(date);
      const veh = up(h.veh).replace(/\s/g, "");
      const doc = { no, date, party: party?.id, so: so?.id || "", ref: str(h.ref), payTerms: str(h.payTerms) || party?.terms || "", shipTo: ship?.id || "", lines, freight: rs.reduce((a, r) => a + (toNum(r.freight) || 0), 0), notes: str(h.notes), status: "Active",
        tr: { mode: "1", veh, dist: toNum(h.dist), tname: str(h.tname), tid: up(h.tid), lr: "", lrdt: "" } };
      if (irn) Object.assign(doc, { irn, ack: str(h.ack).replace(/\.0$/, ""), ackDt: str(h.ackDt), irnManual: true, irnTest: false });
      if (ewb) doc.ewb = ewb;
      const t = party && lines.length ? A.calc(doc).total : lines.reduce((a, l) => a + l.q * l.r, 0);
      out.push({ row: rs.map(r => r._row).join(", "), label: `${no || "(new)"} · ${party?.name || str(h.party)} · ${lines.length} items · ₹${A.inr(t)}${irn ? " · IRN entered" : ""}`, isNew: true, errors: e, warn: [...new Set(w)], doc });
    }
    return out;
  }
};

const SPECS = {
  parts: PARTS, parties: PARTIES, employees: EMPLOYEES, boms: BOMS,
  po: order("po", "Vendor", "Purchase orders", "STMD_purchase_orders", "Vendor quote ref.", "Expected delivery"),
  so: order("so", "Customer", "Customer orders", "STMD_customer_orders", "Customer PO number", "Promised dispatch"),
  grn: PURCHASE, inv: SALES
};

/* ---------- init: add the two buttons to each screen ---------- */
export function init(app) {
  A = app;
  Object.assign(A.fns, { xldown: v => download(v), xlup: v => upload(v), xlblank: v => download(v, true) });
  A.afterRender = (view, m) => {
    const sp = SPECS[view]; if (!sp || !A.canW(sp.col)) return;
    const tools = m.querySelector(".head .tools"); if (!tools || tools.querySelector("[data-fn=xlup]")) return;
    tools.insertAdjacentHTML("afterbegin", `<button class="btn" data-fn="xldown" data-arg="${view}" title="Download the records on this screen in the upload format">⬇ Excel</button><button class="btn" data-fn="xlup" data-arg="${view}" title="Add or update many records from an Excel sheet">⬆ Excel upload</button>`);
  };
}

/* ---------- download (records or blank template) ---------- */
function download(view, blank) {
  const sp = SPECS[view]; const recs = blank ? [] : sp.rows();
  const head = sp.cols.map(c => c[1] + (c[2] ? " *" : ""));
  const data = recs.map(r => sp.cols.map(([k, , , , t]) => t === "date" ? (r[k] ? { d: r[k] } : null) : r[k] ?? null));
  const notes = [["How to fill this sheet"], [""], ["• Keep the first row (headings) as it is. Columns marked * are required. One row per record" + (sp.grouped ? " line; rows with the same number (or item) make one document." : ".")],
    ["• Upload the sheet from the same screen with “Excel upload”. You will see every row checked before anything is saved."],
    ...(sp.col === "parts" || sp.col === "parties" || sp.col === "employees" ? [["• Rows whose " + ({ parts: "part code", parties: "GSTIN (or name)", employees: "employee code" }[sp.col]) + " already exists update that record; other rows are added."]] : []),
    ...(sp.col === "boms" ? [["• A BOM with the same item and version is replaced by the rows in the sheet."]] : []),
    ...(sp.col === "po" || sp.col === "so" ? [["• Orders already in the app are not changed; give new orders a new number or leave Number blank."]] : []),
    ...(sp.col === "inv" ? [["• Invoices are saved without an IRN (unless you fill in one made elsewhere). Generate IRNs in E-Invoice & E-Way Bill. GST is worked out from the part and the customer’s state."]] : []),
    ...(sp.col === "grn" ? [["• Stock is added to the store in Receive into. A vendor invoice already in Incoming is skipped."]] : []),
    [""], ["Column", "Required", "What to enter"], ...sp.cols.map(c => [c[1], c[2] ? "Yes" : "", c[3] || ""])];
  const blob = xlsx([{ name: sp.title.slice(0, 31), rows: [head, ...data], widths: sp.cols.map(c => Math.max(12, Math.min(34, c[1].length + 4))), header: true }, { name: "Notes", rows: notes, widths: [34, 10, 70] }]);
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = sp.file + (blank ? "_template" : "_" + A.today()) + ".xlsx"; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ---------- upload: read, check, preview, save ---------- */
function upload(view) {
  const sp = SPECS[view];
  A.open("Excel upload — " + sp.title, `<p class="note" style="margin-top:0">Use the sheet from <b>⬇ Excel</b> on this screen (it has the right columns), or <button class="lnk" data-fn="xlblank" data-arg="${view}">download a blank template</button>. Excel (.xlsx, .xls) or CSV. Nothing is saved until you check the preview and press Import.</p>
    <label class="btn pri" style="display:inline-flex;cursor:pointer">Choose file<input type="file" id="xf" accept=".xlsx,.xls,.csv" hidden></label> <span id="xn" class="note"></span><div id="xp"></div><div class="err" id="er"></div>`,
    `<button class="btn" data-x>Close</button><button class="btn pri" id="sv" disabled>Import</button>`);
  let items = [];
  A.$("#xf").onchange = async e => {
    const file = e.target.files[0]; if (!file) return; A.$("#xn").textContent = file.name; A.$("#er").textContent = ""; A.$("#xp").innerHTML = "";
    try {
      const rows = await readSheet(file);
      const hi = rows.findIndex(r => r && r.filter(v => v != null && v !== "").length >= 2); if (hi < 0) throw new Error("The sheet is empty.");
      const hdr = rows[hi].map(h => norm(h ?? ""));
      const map = sp.cols.map(([k, l]) => { const n = norm(l); let i = hdr.indexOf(n); if (i < 0) i = hdr.findIndex(h => h && (h.startsWith(n) || n.startsWith(h))); return [k, i]; });
      const missing = sp.cols.filter((c, j) => c[2] && map[j][1] < 0).map(c => c[1]);
      if (missing.length) throw new Error("These required columns are missing: " + missing.join(", ") + ". Use the template from ⬇ Excel.");
      const recs = rows.slice(hi + 1).map((r, j) => ({ r: r || [], j })).filter(({ r }) => r.some(v => v != null && String(v).trim() !== ""))
        .map(({ r, j }) => { const o = { _row: hi + j + 2 }; map.forEach(([k, i]) => o[k] = i < 0 ? null : r[i] ?? null); return o; });
      if (!recs.length) throw new Error("No data rows under the headings.");
      items = sp.build(recs);
      // a column left out of the sheet keeps the value already saved (only blanks in a present column clear it)
      const absent = map.filter(([, i]) => i < 0).map(([k]) => k);
      if (!sp.grouped && absent.length) items.forEach(x => { const o = x.doc.id && S()[sp.col].find(d => d.id === x.doc.id); if (o) absent.forEach(k => { if (k in o) x.doc[k] = o[k]; else delete x.doc[k]; }); });
      preview(sp, items);
    } catch (err) { A.$("#er").textContent = err.message; A.$("#sv").disabled = true; }
  };
  A.$("#sv").onclick = async () => {
    const ok = items.filter(x => !x.errors.length); if (!ok.length) return;
    const btn = A.$("#sv"); btn.disabled = true; btn.textContent = "Importing…";
    try {
      const saved = [];
      for (let i = 0; i < ok.length; i += 500) { const r = await A.api("bulk", { col: sp.col, docs: ok.slice(i, i + 500).map(x => x.doc) }); saved.push(...r.docs); }
      saved.forEach(d => A.upsert(sp.col, d)); A.close(); A.render();
      const n = ok.filter(x => x.isNew).length; A.toast(`${sp.title}: ${n} added, ${ok.length - n} updated` + (items.length > ok.length ? `, ${items.length - ok.length} skipped` : ""));
    } catch (err) { A.$("#er").textContent = "Not saved: " + err.message; btn.disabled = false; btn.textContent = "Import"; }
  };
}

function preview(sp, items) {
  const bad = items.filter(x => x.errors.length), ok = items.length - bad.length, add = items.filter(x => !x.errors.length && x.isNew).length;
  const list = items.slice().sort((a, b) => !!b.errors.length - !!a.errors.length).slice(0, 300);
  A.$("#xp").innerHTML = `<div class="note" style="margin:12px 0"><b>${items.length}</b> ${sp.grouped ? "documents" : "rows"} read: <b>${add}</b> new, <b>${ok - add}</b> update${bad.length ? `, <b style="color:var(--bad)">${bad.length} with errors (will be skipped)</b>` : ""}.</div>
    <div class="scroll" style="max-height:340px"><table class="lines"><thead><tr><th>Row</th><th>Record</th><th>Result</th></tr></thead><tbody>${list.map(x => `<tr><td>${A.esc(x.row)}</td><td>${A.esc(x.label)}</td><td>${x.errors.length ? `<span style="color:var(--bad)">${x.errors.map(A.esc).join("<br>")}</span>` : x.isNew ? A.chip("New") : A.chip("Update")}${!x.errors.length && x.warn && x.warn.length ? `<br><span style="color:var(--warn)">${x.warn.map(A.esc).join("<br>")}</span>` : ""}</td></tr>`).join("")}</tbody></table></div>
    ${items.length > 300 ? `<p class="note">Showing the first 300.</p>` : ""}`;
  const b = A.$("#sv"); b.disabled = !ok; b.textContent = ok ? `Import ${ok}` : "Import";
}

/* ---------- tiny .xlsx writer (stored zip, inline strings) ---------- */
const X = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const colL = i => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - 1 - m) / 26; } return s; };
const serial = iso => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5;
function sheetXml({ rows, widths, header }) {
  const cols = widths ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => { const ref = colL(ci) + (ri + 1); if (v == null || v === "") return "";
    if (typeof v === "object" && v.d) return /^\d{4}-\d\d-\d\d/.test(v.d) ? `<c r="${ref}" s="2"><v>${serial(v.d)}</v></c>` : "";
    if (typeof v === "number" && isFinite(v)) return `<c r="${ref}"${header && ri === 0 ? ' s="1"' : ""}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${(header && ri === 0) || (!header && ri === 0) ? ' s="1"' : ""}><is><t xml:space="preserve">${X(v)}</t></is></c>`; }).join("")}</row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${header ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : ""}${cols}<sheetData>${body}</sheetData></worksheet>`;
}
function xlsx(sheets) {
  const f = {};
  f["[Content_Types].xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`;
  f["_rels/.rels"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  f["xl/workbook.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${X(s.name.replace(/[\\/?*[\]:]/g, " "))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
  f["xl/_rels/workbook.xml.rels"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  f["xl/styles.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F4E78"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`;
  sheets.forEach((s, i) => f[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s));
  return new Blob([zip(f)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
let CRC;
function crc32(b) { if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true);
    parts.push(new Uint8Array(h.buffer), nb, data);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
    cen.push(new Uint8Array(c.buffer), nb); off += 30 + nb.length + data.length;
  }
  const cl = cen.reduce((a, b) => a + b.length, 0), n = Object.keys(files).length;
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, n, true); e.setUint16(10, n, true); e.setUint32(12, cl, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)]);
}
