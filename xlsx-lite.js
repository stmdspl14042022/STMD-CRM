// Small spreadsheet reader for bank statements: .xlsx and .csv are read here with no library;
// old .xls files are read with SheetJS, loaded from cdnjs only when needed.
// Returns an array of rows; each row is an array of cell values (string | number | Date | null).

export async function readSheet(file) {
  const name = file.name.toLowerCase(), buf = await file.arrayBuffer();
  if (name.endsWith(".csv") || name.endsWith(".txt")) return parseCsv(new TextDecoder().decode(buf));
  const u8 = new Uint8Array(buf);
  if (u8[0] === 0x50 && u8[1] === 0x4b) return readXlsx(u8);           // zip = .xlsx
  return readWithSheetJS(buf);                                         // .xls (BIFF) or HTML-in-.xls
}

/* ---------- CSV ---------- */
export function parseCsv(t) {
  const rows = [], d = (t.match(/^[^\n]*/)[0].split(";").length > t.match(/^[^\n]*/)[0].split(",").length) ? ";" : ",";
  let row = [], cell = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true; else if (c === d) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(v => v.trim() === "" ? null : v.trim()));
}

/* ---------- XLSX (zip + XML) ---------- */
async function unzip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("Not a valid .xlsx file");
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = {};
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const fname = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    files[fname] = { method, csize, off }; p += 46 + nl + xl + cl;
  }
  return async fname => {
    const f = files[fname]; if (!f) return null;
    const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), data = u8.subarray(start, start + f.csize);
    if (f.method === 0) return new TextDecoder().decode(data);
    const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new TextDecoder().decode(await new Response(ds).arrayBuffer());
  };
}
const xml = s => new DOMParser().parseFromString(s, "application/xml");
const colIdx = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const DATE_FMT_IDS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
export const serialToDate = n => new Date(Date.UTC(1899, 11, 30) + Math.round(n * 864e5));

async function readXlsx(u8) {
  const get = await unzip(u8);
  const wb = xml(await get("xl/workbook.xml")), rels = xml(await get("xl/_rels/workbook.xml.rels") || "<r/>");
  const first = wb.getElementsByTagName("sheet")[0], rid = first?.getAttribute("r:id") || first?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  let target = "worksheets/sheet1.xml";
  for (const r of rels.getElementsByTagName("Relationship")) if (r.getAttribute("Id") === rid) target = r.getAttribute("Target").replace(/^\/?xl\//, "");
  const sst = []; const ss = await get("xl/sharedStrings.xml");
  if (ss) for (const si of xml(ss).getElementsByTagName("si")) sst.push([...si.getElementsByTagName("t")].map(t => t.textContent).join(""));
  // which style indexes are dates
  const dateStyle = new Set(); const st = await get("xl/styles.xml");
  if (st) { const d = xml(st), custom = {}; for (const nf of d.getElementsByTagName("numFmt")) custom[nf.getAttribute("numFmtId")] = nf.getAttribute("formatCode");
    const xfs = d.getElementsByTagName("cellXfs")[0]; if (xfs) [...xfs.getElementsByTagName("xf")].forEach((xf, i) => { const id = +xf.getAttribute("numFmtId"); if (DATE_FMT_IDS.has(id) || (custom[id] && /[dy]/i.test(custom[id].replace(/\[[^\]]*\]|"[^"]*"/g, "")))) dateStyle.add(i); }); }
  const sh = xml(await get("xl/" + target)), rows = [];
  for (const r of sh.getElementsByTagName("row")) {
    const ri = +r.getAttribute("r") - 1, row = rows[ri] = [];
    for (const c of r.getElementsByTagName("c")) {
      const t = c.getAttribute("t"), s = +c.getAttribute("s"), v = c.getElementsByTagName("v")[0]?.textContent, i = colIdx(c.getAttribute("r"));
      let val = null;
      if (t === "s") val = sst[+v]; else if (t === "inlineStr") val = [...c.getElementsByTagName("t")].map(x => x.textContent).join(""); else if (t === "str" || t === "e") val = v ?? null;
      else if (t === "b") val = v === "1"; else if (v != null && v !== "") val = dateStyle.has(s) ? serialToDate(+v) : +v;
      row[i] = val;
    }
  }
  return Array.from(rows, r => Array.from(r || [], x => x === undefined ? null : x));
}

/* ---------- .xls via SheetJS (cdnjs) ---------- */
function loadSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"; s.onload = () => ok(window.XLSX); s.onerror = () => no(new Error("Could not load the .xls reader. Save the file as .xlsx or .csv and try again.")); document.head.appendChild(s); });
}
async function readWithSheetJS(buf) {
  const X = await loadSheetJS(), wb = X.read(buf, { type: "array", cellDates: true });
  return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
}

/* ---------- bank statement mapping ---------- */
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
export function toISO(v) {
  if (v == null || v === "") return null;
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 20000 && v < 80000) return serialToDate(v).toISOString().slice(0, 10);
  const s = String(v).trim(); let m;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  if ((m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/.exec(s))) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  if ((m = /^(\d{1,2})[-/. ]([A-Za-z]{3})[A-Za-z]*[-/. ,]+(\d{2,4})/.exec(s)) && MON[m[2].toLowerCase()] != null) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${String(MON[m[2].toLowerCase()] + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  return null;
}
export const toNum = v => { if (v == null || v === "") return 0; if (typeof v === "number") return v; const s = String(v).replace(/[₹,\s]|INR|Rs\.?/gi, ""); const neg = /^\(.*\)$/.test(s) || /-$/.test(s); const n = parseFloat(s.replace(/[()]/g, "").replace(/-$/, "")); return isNaN(n) ? 0 : (neg ? -Math.abs(n) : n); };

const FIELDS = { date: /^(txn\.?\s*|transaction\s*|tran\s*|posting\s*)?date$|^date\b/i, vdate: /value\s*d(a)?te?/i, desc: /narration|description|particulars|details|remarks|transaction\s*details/i,
  ref: /ch(e)?q(ue)?|ref|utr|instrument/i, wd: /withdraw|debit|\bdr\b|paid\s*out|payments?$/i, dep: /deposit|credit|\bcr\b|paid\s*in|receipts?$/i, bal: /balance/i, amt: /^amount|txn\s*amount|transaction\s*amount/i, type: /^(dr\s*\/\s*cr|cr\s*\/\s*dr|type|txn\s*type|debit\s*\/\s*credit)$/i };
/** find the header row and guess columns */
export function detect(rows) {
  let best = { score: 0 };
  rows.slice(0, 40).forEach((r, ri) => {
    const map = {}; (r || []).forEach((c, ci) => { if (typeof c !== "string") return; const s = c.trim();
      for (const [k, re] of Object.entries(FIELDS)) if (map[k] == null && re.test(s) && !(k === "date" && FIELDS.vdate.test(s)) && !(k === "ref" && FIELDS.desc.test(s)) && !(k === "dep" && FIELDS.bal.test(s)) && !(k === "wd" && FIELDS.bal.test(s))) { map[k] = ci; break; } });
    const score = (map.date != null) * 3 + (map.desc != null) + ((map.wd != null && map.dep != null) || map.amt != null) * 3 + (map.bal != null);
    if (score > best.score) best = { score, row: ri, map };
  });
  if (best.score < 6) return null;
  if (best.map.date == null && best.map.vdate != null) best.map.date = best.map.vdate;
  return { header: best.row, map: best.map };
}
/** turn rows into statement lines using a column map */
export function extract(rows, header, map) {
  const out = [];
  for (const r of rows.slice(header + 1)) {
    if (!r) continue; const date = toISO(r[map.date]); if (!date) continue;
    let wd = 0, dep = 0;
    if (map.wd != null || map.dep != null) { wd = Math.abs(toNum(r[map.wd])); dep = Math.abs(toNum(r[map.dep])); }
    else if (map.amt != null) { const a = toNum(r[map.amt]), t = String(r[map.type] ?? "").toLowerCase(); if (/^d|dr|debit|withdraw/.test(t) || (!t && a < 0)) wd = Math.abs(a); else dep = Math.abs(a); }
    if (!wd && !dep) continue;
    out.push({ date, desc: String(r[map.desc] ?? "").replace(/\s+/g, " ").trim(), ref: r[map.ref] == null ? "" : String(r[map.ref]).trim(), wd: Math.round(wd * 100) / 100, dep: Math.round(dep * 100) / 100, bal: map.bal != null && r[map.bal] != null ? Math.round(toNum(r[map.bal]) * 100) / 100 : null });
  }
  return out;
}
