// GST Suvidha Provider adapter.
//   GSP_MODE=test -> simulated IRP (no government call), for trying the app safely
//   GSP_MODE=nic  -> NIC e-invoice API v1.03/1.04 through your GSP's URL (encrypted flow)
import crypto from "node:crypto";

const env = k => process.env[k] || "";
export const mode = () => (env("GSP_MODE") || "test").toLowerCase();
export const gstin = () => env("GSTIN") || "09ABICS2808L1ZX";

export class GspError extends Error {
  constructor(errors, info) { super(errors.map(e => `${e.code}: ${e.message}`).join("; ")); this.errors = errors; this.info = info; }
}

/* ---------------- test mode ---------------- */
const pad = (n, l) => String(n).padStart(l, "0");
const nowIst = () => { const d = new Date(Date.now() + 5.5 * 3600e3); return d.toISOString().replace("T", " ").slice(0, 19); };
const addDays = (s, n) => { const d = new Date(s.replace(" ", "T") + "Z"); d.setUTCDate(d.getUTCDate() + n); return pad(d.getUTCDate(), 2) + "/" + pad(d.getUTCMonth() + 1, 2) + "/" + d.getUTCFullYear() + " 11:59:00 PM"; };
const ewbDays = km => Math.max(1, Math.ceil((+km || 100) / 200));
function testIrn(p) {
  const [dd, mm, yy] = p.DocDtls.Dt.split("/").map(Number); const a = mm >= 4 ? yy : yy - 1;
  const irn = crypto.createHash("sha256").update(gstin() + `${a}-${String((a + 1) % 100).padStart(2, "0")}` + p.DocDtls.Typ + p.DocDtls.No).digest("hex");
  const at = nowIst();
  const jwt = [{ alg: "TEST", typ: "JWT" }, { data: JSON.stringify({ SellerGstin: gstin(), BuyerGstin: p.BuyerDtls.Gstin, DocNo: p.DocDtls.No, DocTyp: "INV", DocDt: p.DocDtls.Dt, TotInvVal: p.ValDtls.TotInvVal, ItemCnt: p.ItemList.length, MainHsnCode: p.ItemList[0]?.HsnCd, Irn: irn, IrnDt: at }) }]
    .map(o => Buffer.from(JSON.stringify(o)).toString("base64url")).join(".") + ".TEST-SIGNATURE";
  const r = { AckNo: Number("1126" + pad(Math.floor(Math.random() * 1e11), 11)), AckDt: at, Irn: irn, SignedQRCode: jwt, Status: "ACT", test: true };
  if (p.EwbDtls) Object.assign(r, testEwb(p.EwbDtls.Distance, at));
  return r;
}
const testEwb = (km, at = nowIst()) => ({ EwbNo: Number("1" + pad(Math.floor(Math.random() * 1e11), 11)), EwbDt: at, EwbValidTill: addDays(at, ewbDays(km)) });

/* ---------------- NIC mode ---------------- */
const aesEnc = (key, buf) => { const c = crypto.createCipheriv("aes-256-ecb", key, null); return Buffer.concat([c.update(buf), c.final()]); };
const aesDec = (key, buf) => { const c = crypto.createDecipheriv("aes-256-ecb", key, null); return Buffer.concat([c.update(buf), c.final()]); };
export const _crypto = { aesEnc, aesDec };

function headers(extra = {}) {
  let x = {}; try { x = JSON.parse(env("GSP_EXTRA_HEADERS") || "{}"); } catch { }
  return { "Content-Type": "application/json", client_id: env("GSP_CLIENT_ID"), client_secret: env("GSP_CLIENT_SECRET"), Gstin: gstin(), ...x, ...extra };
}
async function call(path, body, extra, method = "POST") {
  const url = env("GSP_BASE_URL").replace(/\/$/, "") + path;
  const res = await fetch(url, { method, headers: headers(extra), body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let j;
  try { j = JSON.parse(text); } catch { throw new GspError([{ code: "HTTP" + res.status, message: text.slice(0, 300) || res.statusText }]); }
  return j;
}
const errs = j => (j.ErrorDetails || [{ ErrorCode: "?", ErrorMessage: JSON.stringify(j).slice(0, 300) }]).map(e => ({ code: e.ErrorCode, message: e.ErrorMessage }));

async function auth(cache) {
  const c = await cache.get();
  if (c && c.exp > Date.now() + 10 * 60e3) return { token: c.token, sek: Buffer.from(c.sek, "base64") };
  const appKey = crypto.randomBytes(32);
  const payload = Buffer.from(JSON.stringify({ UserName: env("EINV_USERNAME"), Password: env("EINV_PASSWORD"), AppKey: appKey.toString("base64"), ForceRefreshAccessToken: false })).toString("base64");
  const pem = env("NIC_PUBLIC_KEY").includes("BEGIN") ? env("NIC_PUBLIC_KEY").replace(/\\n/g, "\n") : `-----BEGIN PUBLIC KEY-----\n${env("NIC_PUBLIC_KEY")}\n-----END PUBLIC KEY-----`;
  const data = crypto.publicEncrypt({ key: pem, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(payload)).toString("base64");
  const j = await call("/eivital/v1.04/auth", { Data: data });
  if (String(j.Status) !== "1") throw new GspError(errs(j));
  const sek = aesDec(appKey, Buffer.from(j.Data.Sek, "base64"));
  const exp = j.Data.TokenExpiry ? Date.parse(j.Data.TokenExpiry.replace(" ", "T") + "+05:30") : Date.now() + 5 * 3600e3;
  await cache.set({ token: j.Data.AuthToken, sek: sek.toString("base64"), exp });
  return { token: j.Data.AuthToken, sek };
}
async function secure(cache, path, payload, retry = true) {
  const a = await auth(cache);
  const body = { Data: aesEnc(a.sek, Buffer.from(JSON.stringify(payload))).toString("base64") };
  const j = await call(path, body, { user_name: env("EINV_USERNAME"), AuthToken: a.token });
  if (String(j.Status) === "1") return JSON.parse(aesDec(a.sek, Buffer.from(j.Data, "base64")).toString("utf8"));
  const e = errs(j);
  if (retry && e.some(x => ["1005", "1004"].includes(String(x.code)))) { await cache.set(null); return secure(cache, path, payload, false); } // token expired
  throw new GspError(e, j.InfoDtls);
}

/* ---------------- public API ---------------- */
export async function generateIrn(payload, cache) {
  if (mode() !== "nic") return testIrn(payload);
  try { return await secure(cache, "/eicore/v1.03/Invoice", payload); }
  catch (e) {
    // 2150 = duplicate IRN: the IRP already has it, return the existing one
    const dup = e.errors?.some(x => String(x.code) === "2150") && e.info?.find?.(i => i.InfCd === "DUPIRN");
    if (dup) return { ...dup.Desc, duplicate: true };
    throw e;
  }
}
export async function generateEwb(payload, cache) {
  if (mode() !== "nic") return testEwb(payload.Distance);
  return secure(cache, "/eiewb/v1.03/ewaybill", payload);
}
export async function cancelIrn(irn, reason, remark, cache) {
  if (mode() !== "nic") return { Irn: irn, CancelDate: nowIst(), test: true };
  return secure(cache, "/eicore/v1.03/Invoice/Cancel", { Irn: irn, CnlRsn: String(reason), CnlRem: remark });
}
export const describe = () => ({ mode: mode(), gstin: gstin(), base: mode() === "nic" ? env("GSP_BASE_URL") : "simulated", configured: mode() !== "nic" || !!(env("GSP_BASE_URL") && env("GSP_CLIENT_ID") && env("EINV_USERNAME") && env("NIC_PUBLIC_KEY")) });
