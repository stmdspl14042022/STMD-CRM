// Shared GST logic — used by the browser app AND the server function, so both compute identical numbers.
export const CO = {
  name: "STMD SEMICONDUCTOR PRIVATE LIMITED", gstin: "09ABICS2808L1ZX",
  a1: "Plot No. 362, Ground & First Floor, Udyog Kendra-2", a2: "Ecotech 3, Near Astha Enterprises",
  loc: "Greater Noida", dist: "Gautam Buddha Nagar", pin: 201306, st: "09", stn: "Uttar Pradesh"
};
export const STATES = {"01":"Jammu & Kashmir","02":"Himachal Pradesh","03":"Punjab","04":"Chandigarh","05":"Uttarakhand","06":"Haryana","07":"Delhi","08":"Rajasthan","09":"Uttar Pradesh","10":"Bihar","11":"Sikkim","12":"Arunachal Pradesh","13":"Nagaland","14":"Manipur","15":"Mizoram","16":"Tripura","17":"Meghalaya","18":"Assam","19":"West Bengal","20":"Jharkhand","21":"Odisha","22":"Chhattisgarh","23":"Madhya Pradesh","24":"Gujarat","26":"Dadra & Nagar Haveli and Daman & Diu","27":"Maharashtra","29":"Karnataka","30":"Goa","31":"Lakshadweep","32":"Kerala","33":"Tamil Nadu","34":"Puducherry","35":"Andaman & Nicobar","36":"Telangana","37":"Andhra Pradesh","38":"Ladakh","97":"Other Territory","96":"Other Country"};
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const n2 = v => Math.round((+v || 0) * 100) / 100;
export const dmy = s => s ? s.split("-").reverse().join("/") : "";
export const fy = s => { const [y, m] = s.split("-").map(Number); const a = m >= 4 ? y : y - 1; return String(a % 100).padStart(2, "0") + "-" + String((a + 1) % 100).padStart(2, "0"); };
export const EWB_LIMIT = 50000;

/** ctx = { part:id=>part, party:id=>party } */
export function calc(d, ctx, partyId) {
  const pt = ctx.party(partyId || d.party) || {}; const intra = (pt.st || "09") === "09";
  let ass = 0, cg = 0, sg = 0, ig = 0;
  const lines = (d.lines || []).filter(l => l.p).map(l => {
    const p = ctx.part(l.p) || {}, g = +(p.gst ?? 18), tx = n2(l.q * l.r); let c = 0, s = 0, i = 0;
    if (intra) { c = n2(tx * g / 200); s = c } else i = n2(tx * g / 100);
    ass += tx; cg += c; sg += s; ig += i; return { ...l, part: p, g, tx, c, s, i, tot: n2(tx + c + s + i) };
  });
  // Freight charged on the invoice: taxed at the highest GST rate of the goods (18% if none)
  const ftx = n2(d.freight), fg = ftx ? (lines.length ? Math.max(...lines.map(l => l.g)) : 18) : 0;
  const fc = ftx && intra ? n2(ftx * fg / 200) : 0, fi = ftx && !intra ? n2(ftx * fg / 100) : 0;
  const freight = { tx: ftx, g: fg, c: fc, s: fc, i: fi, tot: n2(ftx + fc + fc + fi) };
  const goods = n2(ass); ass += ftx; cg += fc; sg += fc; ig += fi;
  ass = n2(ass); cg = n2(cg); sg = n2(sg); ig = n2(ig);
  // Manual discount (₹) taken off after GST: taxable value and GST stay as they are, only the invoice total comes down
  const disc = Math.min(Math.max(0, n2(d.disc)), n2(ass + cg + sg + ig));
  const raw = n2(ass + cg + sg + ig - disc), total = Math.round(raw);
  return { lines, goods, freight, ass, cg, sg, ig, disc, raw, total, round: n2(total - raw), intra, pt };
}

/** Credit / debit note arithmetic. With item lines, GST follows each part's rate; without lines (rate difference,
 *  discount) the note carries one taxable value at d.gst %. d.round, when set, is kept as given (e.g. from Tally). */
export function noteCalc(d, ctx) {
  const pt = ctx.party(d.party) || {}; const intra = (pt.st || "09") === "09"; const G = +(d.gst ?? 18);
  let ass = 0, cg = 0, sg = 0, ig = 0;
  const split = (tx, g) => intra ? { c: n2(tx * g / 200), s: n2(tx * g / 200), i: 0 } : { c: 0, s: 0, i: n2(tx * g / 100) };
  const lines = (d.lines || []).filter(l => l.p).map(l => {
    const p = ctx.part(l.p) || {}, g = +(p.gst ?? G), tx = n2(l.q * l.r), t = split(tx, g);
    ass += tx; cg += t.c; sg += t.s; ig += t.i; return { ...l, part: p, g, tx, ...t, tot: n2(tx + t.c + t.s + t.i) };
  });
  if (!lines.length && +d.taxable) { const tx = n2(d.taxable), t = split(tx, G); ass += tx; cg += t.c; sg += t.s; ig += t.i; }
  const goods = n2(ass), ftx = n2(d.freight), fg = lines.length ? Math.max(...lines.map(l => l.g)) : G, f = ftx ? split(ftx, fg) : { c: 0, s: 0, i: 0 };
  ass = n2(ass + ftx); cg = n2(cg + f.c); sg = n2(sg + f.s); ig = n2(ig + f.i);
  const raw = n2(ass + cg + sg + ig), round = d.round != null && d.round !== "" ? n2(d.round) : n2(Math.round(raw) - raw);
  return { lines, goods, freight: ftx, ass, cg, sg, ig, raw, round, total: n2(raw + round), intra, pt, g: lines.length ? fg : G };
}

export function words(n) {
  const a = ["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"], b = ["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
  const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? " " + a[x % 10] : ""), three = x => (x >= 100 ? a[Math.floor(x / 100)] + " Hundred" + (x % 100 ? " " : "") : "") + (x % 100 ? two(x % 100) : "");
  if (!n) return "Zero"; let s = "", cr = Math.floor(n / 1e7); n %= 1e7; const l = Math.floor(n / 1e5); n %= 1e5; const t = Math.floor(n / 1e3); n %= 1e3;
  if (cr) s += words(cr) + " Crore "; if (l) s += two(l) + " Lakh "; if (t) s += two(t) + " Thousand "; if (n) s += three(n); return s.trim();
}

const shipParty = (d, ctx) => d.shipTo && d.shipTo !== d.party ? ctx.party(d.shipTo) : null;

/** Problems that would make the IRP reject the invoice. */
export function validate(d, ctx, needEwb) {
  const e = [], b = ctx.party(d.party) || {}, sh = shipParty(d, ctx), t = d.tr || {};
  if (!GSTIN_RE.test(b.gstin || "")) e.push("Customer GSTIN missing or invalid");
  if (!/^\d{6}$/.test(String(b.pin || ""))) e.push("Customer PIN code must be 6 digits");
  if (!b.a1) e.push("Customer address missing");
  if (!b.city || b.city.length < 3) e.push("Customer city must be at least 3 letters");
  if (String(d.no || "").length > 16) e.push("Invoice number longer than 16 characters");
  (d.lines || []).forEach(l => { const p = ctx.part(l.p) || {}; if (!/^\d{4,8}$/.test(String(p.hsn || ""))) e.push(`${p.code || "Item"}: HSN code missing`); });
  if (sh) { if (!GSTIN_RE.test(sh.gstin || "")) e.push("Ship-to GSTIN is mandatory when ship-to differs from bill-to"); if (!/^\d{6}$/.test(String(sh.pin || ""))) e.push("Ship-to PIN code"); }
  if (needEwb && !t.veh && !t.tid) e.push("E-way bill needs a vehicle number or transporter ID");
  return e;
}

/** NIC e-invoice schema v1.1 */
export function einvPayload(d, ctx) {
  const c = calc(d, ctx), b = c.pt, t = d.tr || {}, sh = shipParty(d, ctx);
  const o = {
    Version: "1.1", TranDtls: { TaxSch: "GST", SupTyp: "B2B", RegRev: "N", IgstOnIntra: "N" },
    DocDtls: { Typ: "INV", No: d.no, Dt: dmy(d.date) },
    SellerDtls: { Gstin: CO.gstin, LglNm: CO.name, TrdNm: CO.name, Addr1: CO.a1, Addr2: CO.a2, Loc: CO.loc, Pin: CO.pin, Stcd: CO.st },
    BuyerDtls: { Gstin: b.gstin, LglNm: b.name, Pos: b.st, Addr1: b.a1, ...(b.a2 ? { Addr2: b.a2 } : {}), Loc: b.city, Pin: +b.pin, Stcd: b.st },
    ItemList: c.lines.map((l, i) => ({ SlNo: String(i + 1), PrdDesc: ((l.part.code || "") + " " + (l.part.desc || "")).trim().slice(0, 300), IsServc: "N", HsnCd: String(l.part.hsn), Qty: +l.q, Unit: l.part.uom || "NOS", UnitPrice: +(+l.r).toFixed(3), TotAmt: l.tx, Discount: 0, AssAmt: l.tx, GstRt: l.g, IgstAmt: l.i, CgstAmt: l.c, SgstAmt: l.s, CesRt: 0, CesAmt: 0, CesNonAdvlAmt: 0, StateCesRt: 0, StateCesAmt: 0, StateCesNonAdvlAmt: 0, OthChrg: 0, TotItemVal: l.tot })).concat(c.freight.tx ? [{ SlNo: String(c.lines.length + 1), PrdDesc: "Freight charges", IsServc: "Y", HsnCd: "996511", Qty: 1, Unit: "OTH", UnitPrice: c.freight.tx, TotAmt: c.freight.tx, Discount: 0, AssAmt: c.freight.tx, GstRt: c.freight.g, IgstAmt: c.freight.i, CgstAmt: c.freight.c, SgstAmt: c.freight.s, CesRt: 0, CesAmt: 0, CesNonAdvlAmt: 0, StateCesRt: 0, StateCesAmt: 0, StateCesNonAdvlAmt: 0, OthChrg: 0, TotItemVal: c.freight.tot }] : []),
    ValDtls: { AssVal: c.ass, CgstVal: c.cg, SgstVal: c.sg, IgstVal: c.ig, CesVal: 0, StCesVal: 0, Discount: c.disc, OthChrg: 0, RndOffAmt: c.round, TotInvVal: c.total }
  };
  if (sh) o.ShipDtls = { Gstin: sh.gstin, LglNm: sh.name, Addr1: sh.a1, ...(sh.a2 ? { Addr2: sh.a2 } : {}), Loc: sh.city, Pin: +sh.pin, Stcd: sh.st };
  if (t.veh || t.tid) o.EwbDtls = ewbDtls(t);
  return o;
}
function ewbDtls(t) {
  return { Distance: +t.dist || 0, TransMode: t.mode || "1", ...(t.tid ? { TransId: t.tid } : {}), ...(t.tname ? { TransName: t.tname } : {}), ...(t.lr ? { TransDocNo: t.lr } : {}), ...(t.lrdt ? { TransDocDt: dmy(t.lrdt) } : {}), ...(t.veh ? { VehNo: t.veh, VehType: "R" } : {}) };
}
/** E-way bill by IRN (after IRN exists) */
export const ewbByIrnPayload = d => ({ Irn: d.irn, ...ewbDtls(d.tr || {}) });

/** Offline fallback: NIC e-way bill bulk-upload JSON */
export function ewbBulk(d, ctx) {
  const c = calc(d, ctx), b = c.pt, t = d.tr || {}, sh = shipParty(d, ctx) || b;
  return { userGstin: CO.gstin, supplyType: "O", subSupplyType: 1, subSupplyDesc: "", docType: "INV", docNo: d.no, docDate: dmy(d.date), fromGstin: CO.gstin, fromTrdName: CO.name, fromAddr1: CO.a1, fromAddr2: CO.a2, fromPlace: CO.loc, fromPincode: CO.pin, fromStateCode: 9, actFromStateCode: 9,
    toGstin: b.gstin || "URP", toTrdName: b.name, toAddr1: sh.a1, toAddr2: sh.a2 || "", toPlace: sh.city, toPincode: +sh.pin, toStateCode: +b.st, actToStateCode: +sh.st, transactionType: sh === b ? 1 : 2, otherValue: n2(c.round + c.freight.tot), totalValue: c.goods, cgstValue: n2(c.cg - c.freight.c), sgstValue: n2(c.sg - c.freight.s), igstValue: n2(c.ig - c.freight.i), cessValue: 0, cessNonAdvolValue: 0, totInvValue: c.total,
    transMode: +(t.mode || 1), transDistance: String(+t.dist || 0), transporterName: t.tname || "", transporterId: t.tid || "", transDocNo: t.lr || "", transDocDate: t.lrdt ? dmy(t.lrdt) : "", vehicleNo: t.veh || "", vehicleType: "R",
    itemList: c.lines.map((l, i) => ({ itemNo: i + 1, productName: l.part.code, productDesc: l.part.desc || "", hsnCode: +l.part.hsn, quantity: +l.q, qtyUnit: l.part.uom || "NOS", taxableAmount: l.tx, sgstRate: c.intra ? l.g / 2 : 0, cgstRate: c.intra ? l.g / 2 : 0, igstRate: c.intra ? 0 : l.g, cessRate: 0, cessNonadvol: 0 })) };
}
