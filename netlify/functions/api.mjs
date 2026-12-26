// STMD CRM API — data storage (Netlify Blobs), login, and automatic e-invoice / e-way bill.
import crypto from "node:crypto";
import * as gsp from "./lib/gsp.mjs";
import { einvPayload, ewbByIrnPayload, validate, calc, EWB_LIMIT } from "../../public/gst-core.js";

export const config = { path: "/api/*" };
const COLS = ["parts", "parties", "po", "so", "grn", "inv", "accounts", "bills", "receipts", "payments", "journals", "expenses", "employees", "payruns", "boms", "prod", "xfer", "smt", "plans", "bankst", "rma", "notes"];
const ALL = COLS;
/* Who may read / write each collection. Everyone may file their own expense claims. */
export const ROLES = {
  admin:    { label: "Admin",    r: ALL, w: ALL, gst: true, approve: true },
  accounts: { label: "Accounts", r: ALL, w: ["parties", "so", "inv", "notes", "accounts", "bills", "receipts", "payments", "journals", "expenses", "employees", "payruns", "bankst"], gst: true, approve: true },
  // every role that sees stock also reads every stock-moving record (grn, inv, xfer, smt, prod, rma) so its figures are right
  sales:    { label: "Sales",    r: ["parts", "parties", "so", "inv", "notes", "receipts", "accounts", "expenses", "boms", "prod", "grn", "xfer", "smt", "plans", "rma"], w: ["parties", "so", "inv", "notes", "expenses"], gst: true },
  store:    { label: "Store",    r: ["parts", "parties", "po", "grn", "so", "inv", "notes", "bills", "accounts", "expenses", "boms", "prod", "xfer", "smt", "plans", "rma"], w: ["parts", "po", "grn", "boms", "prod", "xfer", "smt", "plans", "expenses", "rma"] }
};

/* ---------- storage: Netlify Blobs, or a folder when LOCAL_STORE is set (for testing) ---------- */
let _store;
async function store() {
  if (process.env.LOCAL_STORE) {
    if (_store) return _store;
    const fs = await import("node:fs/promises"), path = await import("node:path"); const dir = process.env.LOCAL_STORE;
    await fs.mkdir(dir, { recursive: true });
    const f = k => path.join(dir, k.replace(/[^a-z0-9_-]/gi, "_") + ".json");
    _store = { get: async k => { try { return JSON.parse(await fs.readFile(f(k), "utf8")) } catch { return null } }, set: (k, v) => fs.writeFile(f(k), JSON.stringify(v)) };
    return _store;
  }
  // Netlify Blobs: open the store fresh on every call. Netlify gives each request a short-lived access token, so a store
  // kept from an earlier request in a warm function fails with "Failed to decode token: Token expired".
  const { getStore } = await import("@netlify/blobs"); const s = getStore({ name: "stmd-crm", consistency: "strong" });
  return { get: k => s.get(k, { type: "json" }), set: (k, v) => s.setJSON(k, v) };
}
const getCol = async c => (await (await store()).get("col-" + c)) || {};
let chain = Promise.resolve(); // serialise writes inside one function instance
// A failed write (e.g. a duplicate number) must not block the writes after it, so the chain itself never stays rejected.
const mutate = (c, fn) => { const p = chain.then(async () => { const s = await store(); const v = (await s.get("col-" + c)) || {}; const r = await fn(v); await s.set("col-" + c, v); return r; }); chain = p.catch(() => {}); return p; };
const tokenCache = { get: async () => (await store()).get("gsp-token"), set: async v => (await store()).set("gsp-token", v) };

/* ---------- users & sessions ---------- */
const SECRET = () => process.env.SESSION_SECRET || crypto.createHash("sha256").update("stmd:" + (process.env.APP_PASSWORD || "")).digest("hex");
const b64u = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const hmac = s => crypto.createHmac("sha256", SECRET()).update(s).digest("base64url");
const makeToken = u => { const p = b64u({ u: u.username, r: u.role, exp: Date.now() + 7 * 864e5 }); return p + "." + hmac(p); };
const hashPw = (pw, salt = crypto.randomBytes(16).toString("hex")) => salt + ":" + crypto.scryptSync(String(pw), salt, 32).toString("hex");
const checkPw = (pw, h) => { if (!h) return false; const [salt, x] = h.split(":"); const y = crypto.scryptSync(String(pw), salt, 32); return crypto.timingSafeEqual(Buffer.from(x, "hex"), y); };
const getUsers = async () => (await (await store()).get("users")) || {};
async function whoami(req) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer /, ""), [p, sig] = t.split(".");
  if (!p || !sig || hmac(p).length !== sig.length || !crypto.timingSafeEqual(Buffer.from(hmac(p)), Buffer.from(sig))) return null;
  const c = JSON.parse(Buffer.from(p, "base64url").toString()); if (c.exp < Date.now()) return null;
  const u = (await getUsers())[c.u]; if (!u || u.active === false || !ROLES[u.role]) return null;
  return { username: u.username, name: u.name, role: u.role, ...ROLES[u.role] };
}
const publicUser = u => ({ username: u.username, name: u.name, role: u.role, active: u.active !== false, emp: u.emp || "" });
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const now = () => new Date().toISOString();

/* ---------- GST actions ---------- */
async function ctx() {
  const [parts, parties] = await Promise.all([getCol("parts"), getCol("parties")]);
  return { part: id => parts[id], party: id => parties[id] };
}
async function genIrn(id) {
  const c = await ctx(); const inv = (await getCol("inv"))[id];
  if (!inv) return json({ error: "Invoice not found" }, 404);
  if (inv.status === "Cancelled") return json({ error: "Invoice is cancelled" }, 400);
  if (inv.irn) return json({ error: "IRN already generated", doc: inv }, 400);
  const total = calc(inv, c).total, t = inv.tr || {}, wantEwb = !!(t.veh || t.tid);
  const problems = validate(inv, c, false);
  if (problems.length) return json({ error: "Fix before generating", problems }, 422);
  try {
    const r = await gsp.generateIrn(einvPayload(inv, c), tokenCache);
    const doc = await mutate("inv", v => {
      const d = v[id]; Object.assign(d, { irn: r.Irn, ack: String(r.AckNo), ackDt: r.AckDt, qr: r.SignedQRCode || d.qr || "", irnTest: !!r.test, gstErr: null, upd: now() });
      if (r.EwbNo) Object.assign(d, { ewb: String(r.EwbNo), ewbDt: r.EwbDt, ewbTill: r.EwbValidTill });
      return d;
    });
    return json({ doc, ewbNeeded: total > EWB_LIMIT && !doc.ewb, ewbSkipped: total > EWB_LIMIT && !wantEwb });
  } catch (e) { return gstFail(id, e); }
}
async function genEwb(id) {
  const c = await ctx(); const inv = (await getCol("inv"))[id];
  if (!inv?.irn) return json({ error: "Generate the IRN first" }, 400);
  if (inv.ewb) return json({ error: "E-way bill already generated", doc: inv }, 400);
  const p = validate(inv, c, true).filter(x => x.startsWith("E-way"));
  if (p.length) return json({ error: "Fix before generating", problems: p }, 422);
  try {
    const r = await gsp.generateEwb(ewbByIrnPayload(inv), tokenCache);
    const doc = await mutate("inv", v => Object.assign(v[id], { ewb: String(r.EwbNo), ewbDt: r.EwbDt, ewbTill: r.EwbValidTill, gstErr: null, upd: now() }));
    return json({ doc });
  } catch (e) { return gstFail(id, e); }
}
async function cancel(id, reason, remark) {
  const inv = (await getCol("inv"))[id];
  if (!inv?.irn) return json({ error: "No IRN to cancel" }, 400);
  try {
    await gsp.cancelIrn(inv.irn, reason || "2", remark || "Cancelled", tokenCache);
    const doc = await mutate("inv", v => Object.assign(v[id], { status: "Cancelled", cancelledAt: now(), cancelReason: remark, upd: now() }));
    return json({ doc });
  } catch (e) { return gstFail(id, e); }
}
async function gstFail(id, e) {
  const problems = e.errors ? e.errors.map(x => `${x.code}: ${x.message}`) : [String(e.message || e)];
  await mutate("inv", v => { if (v[id]) v[id].gstErr = { at: now(), problems }; });
  return json({ error: "The GST portal refused the request", problems }, 502);
}

/* ---------- router ---------- */
// Any unexpected failure comes back as JSON with the reason, so the app shows it instead of a bare "Error 502".
export default async (req) => {
  try { return await route(req); }
  catch (e) { console.error("api failed:", req.method, new URL(req.url).pathname, e); return json({ error: "Server error: " + (e && e.message || String(e)) }, 500); }
};
async function route(req) {
  const url = new URL(req.url), route = url.pathname.replace(/^\/api\//, ""), body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  if (route === "login") {
    if (!process.env.APP_PASSWORD) return json({ error: "APP_PASSWORD is not set in Netlify environment variables" }, 500);
    const users = await getUsers(), name = String(body.username || "").trim().toLowerCase();
    if (!Object.keys(users).length) { // first run: create the admin from APP_PASSWORD
      if (name !== "admin" || body.password !== process.env.APP_PASSWORD) return json({ error: "First sign-in: use username admin and the APP_PASSWORD" }, 401);
      users.admin = { username: "admin", name: "Administrator", role: "admin", pw: hashPw(body.password), active: true };
      await (await store()).set("users", users);
    }
    const u = users[name];
    if (!u || u.active === false || !checkPw(body.password, u.pw)) return json({ error: "Wrong username or password" }, 401);
    return json({ token: makeToken(u), user: { ...publicUser(u), ...ROLES[u.role] } });
  }
  const me = await whoami(req); if (!me) return json({ error: "Please sign in" }, 401);
  const can = (c, m) => ROLES[me.role][m].includes(c);
  try {
    switch (route) {
      case "me": return json({ user: me });
      case "data": {
        const out = {}; await Promise.all(COLS.filter(c => can(c, "r")).map(async c => out[c] = Object.values(await getCol(c))));
        if (out.expenses && !me.approve) out.expenses = out.expenses.filter(e => e.by === me.username);
        out.settings = (await (await store()).get("settings")) || {}; out.gsp = gsp.describe(); out.me = me; out.roles = Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.label]));
        if (me.role === "admin") out.users = Object.values(await getUsers()).map(publicUser);
        return json(out);
      }
      case "save": {
        const { col, doc } = body; if (!COLS.includes(col) || !doc || typeof doc !== "object") return json({ error: "Bad request" }, 400);
        if (!can(col, "w")) return json({ error: "Your role can’t change this" }, 403);
        if (!doc.id) doc.id = crypto.randomUUID(); doc.upd = now(); doc.updBy = me.username;
        const saved = await mutate(col, v => {
          const old = v[doc.id];
          if (col === "expenses" && !me.approve) { // staff: only their own, only while submitted
            if (old && (old.by !== me.username || old.status !== "Submitted")) throw new Error("This claim can no longer be edited");
            doc.by = me.username; doc.byName = me.name; doc.status = "Submitted";
          }
          if (col === "expenses" && !old && !doc.by) { doc.by = me.username; doc.byName = me.name; }
          if (col === "inv" && old?.irn) { v[doc.id] = { ...old, notes: doc.notes, tr: doc.tr, refNote: doc.refNote ?? old.refNote, upd: doc.upd }; return v[doc.id]; }
          if (col === "payruns" && old && old.status === "Paid" && me.role !== "admin") throw new Error("A paid pay run is locked");
          if (["po", "so", "grn", "inv", "bills", "receipts", "payments", "journals", "expenses", "prod", "xfer", "smt", "notes"].includes(col) && doc.no && Object.values(v).some(x => x.no === doc.no && x.id !== doc.id)) throw new Error("Number already used: " + doc.no);
          v[doc.id] = doc; return doc;
        });
        return json({ doc: saved });
      }
      case "bulk": { // many documents in one write, e.g. bank statement lines
        const { col, docs } = body; if (!COLS.includes(col) || !Array.isArray(docs) || docs.length > 5000) return json({ error: "Bad request" }, 400);
        if (!can(col, "w") || col === "expenses") return json({ error: "Not allowed" }, 403);
        const NUMBERED = ["po", "so", "grn", "inv", "bills", "receipts", "payments", "journals", "prod", "xfer", "smt", "notes"];
        const saved = await mutate(col, v => {
          const list = docs.filter(d => d && typeof d === "object"), nos = new Set();
          for (const d of list) {
            if (col === "inv" && d.id && v[d.id]) throw new Error("Bulk upload can only add new invoices"); // never overwrite an invoice (it may carry an IRN)
            if (NUMBERED.includes(col) && d.no) { const k = String(d.no).toUpperCase(); if (nos.has(k) || Object.values(v).some(x => String(x.no).toUpperCase() === k && x.id !== d.id)) throw new Error("Number already used: " + d.no); nos.add(k); }
          }
          return list.map(d => { if (!d.id) d.id = crypto.randomUUID(); if (col === "inv" && !d.irnManual) { delete d.irn; delete d.ack; delete d.ackDt; delete d.signedQr; } d.upd = now(); d.updBy = me.username; v[d.id] = d; return d; });
        });
        return json({ docs: saved });
      }
      case "delete": {
        const { col, id } = body; if (!COLS.includes(col) || !can(col, "w")) return json({ error: "Not allowed" }, 403);
        const r = await mutate(col, v => {
          const o = v[id]; if (!o) return true;
          if (col === "inv" && o.irn) return "Invoices with an IRN can’t be deleted — cancel them instead";
          if (col === "expenses" && !me.approve && (o.by !== me.username || o.status !== "Submitted")) return "This claim can’t be deleted";
          if (col === "payruns" && o.status === "Paid") return "A paid pay run can’t be deleted";
          delete v[id]; return true;
        });
        return r === true ? json({ ok: true }) : json({ error: r }, 400);
      }
      case "settings": {
        if (!["admin", "accounts"].includes(me.role)) return json({ error: "Not allowed" }, 403);
        const cur = (await (await store()).get("settings")) || {}; await (await store()).set("settings", { ...cur, ...(body.settings || {}) }); return json({ ok: true });
      }
      case "import": {
        if (me.role !== "admin") return json({ error: "Only admin can load a backup" }, 403);
        for (const c of COLS) if (Array.isArray(body[c])) await mutate(c, v => { for (const d of body[c]) if (d && d.id) v[d.id] = d; });
        if (body.settings) await (await store()).set("settings", body.settings);
        return json({ ok: true });
      }
      case "users": {
        if (me.role !== "admin") return json({ error: "Only admin manages users" }, 403);
        const users = await getUsers(), u = body.user || {}, name = String(u.username || "").trim().toLowerCase();
        if (!/^[a-z0-9._-]{3,30}$/.test(name)) return json({ error: "Username: 3–30 letters, digits, . _ -" }, 400);
        if (!ROLES[u.role]) return json({ error: "Pick a role" }, 400);
        const old = users[name]; if (!old && !u.password) return json({ error: "Set a password for the new user" }, 400);
        if (u.password && String(u.password).length < 8) return json({ error: "Password must be at least 8 characters" }, 400);
        if (name === me.username && (u.role !== "admin" || u.active === false)) return json({ error: "You can’t remove your own admin access" }, 400);
        users[name] = { ...(old || {}), username: name, name: u.name || name, role: u.role, active: u.active !== false, emp: u.emp || "", pw: u.password ? hashPw(u.password) : old.pw };
        await (await store()).set("users", users); return json({ users: Object.values(users).map(publicUser) });
      }
      case "password": {
        const users = await getUsers(), u = users[me.username];
        if (!checkPw(body.old, u.pw)) return json({ error: "Current password is wrong" }, 400);
        if (String(body.new || "").length < 8) return json({ error: "New password must be at least 8 characters" }, 400);
        u.pw = hashPw(body.new); await (await store()).set("users", users); return json({ ok: true });
      }
      case "file/put": { // receipts & attachments, as data URLs
        const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(String(body.data || "")); if (!m) return json({ error: "Bad file" }, 400);
        if (m[2].length > 2.8e6) return json({ error: "File too large (max ~2 MB)" }, 400);
        if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(m[1])) return json({ error: "Only JPG, PNG, WebP or PDF" }, 400);
        const id = crypto.randomUUID(); await (await store()).set("file-" + id, { type: m[1], b64: m[2], by: me.username, at: now() }); return json({ id });
      }
      case "file/get": {
        const f = await (await store()).get("file-" + String(url.searchParams.get("id") || "").replace(/[^a-f0-9-]/g, ""));
        if (!f) return json({ error: "Not found" }, 404);
        return new Response(Buffer.from(f.b64, "base64"), { headers: { "content-type": f.type, "cache-control": "private, max-age=3600" } });
      }
      case "gst/irn": case "gst/ewb": case "gst/cancel":
        if (!me.gst) return json({ error: "Your role can’t file e-invoices" }, 403);
        return route === "gst/irn" ? genIrn(body.id) : route === "gst/ewb" ? genEwb(body.id) : cancel(body.id, body.reason, body.remark);
      default: return json({ error: "Not found" }, 404);
    }
  } catch (e) { return json({ error: e.message || String(e) }, 400); }
}
