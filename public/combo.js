// Type-ahead for every long drop-down in the app.
// Every party / part / ledger picker, and any other <select> with 8+ options, gets a text box on top of it: type any letters and
// matching entries are suggested instantly (code, name, GSTIN… anything in the option text).
// The original <select> stays in the form (hidden) and still holds the value, so every
// existing save / change handler keeps working unchanged. Add data-nocombo to opt out.
(() => {
  const MIN = 8, MAX = 60;
  // Lookup fields (parties, parts, ledgers…) always get type-ahead, even while the list is short.
  const LOOKUP = /party|shipto|vendor|customer|part|item|component|board|product|ledger|acct|employee|\b(fg|so|po|grn|bom|emp|lsP|dsp)\b/i;
  const css = document.createElement("style");
  css.textContent = `.cbx{position:relative;display:block;width:100%}.cbx>input{width:100%}
.cbx>select{display:none!important}
.cbx>input{min-height:40px;border:1px solid var(--line);border-radius:8px;padding:0 10px;background:var(--bg)}
.tools .cbx{display:inline-block;width:auto;min-width:240px}
.cbl{position:fixed;z-index:9999;background:var(--sheet,#fff);color:inherit;border:1px solid var(--line,#ccd);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.18);max-height:280px;overflow:auto;font-size:14px;padding:4px 0}
.cbl div{padding:6px 10px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cbl div.on{background:var(--vio,#1f4e78);color:#fff}.cbl b{font-weight:700;text-decoration:underline}
.cbl .none{color:var(--mute,#888);cursor:default}`;
  document.head.appendChild(css);

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  let list = null, cur = null; // open dropdown + its combo

  const close = () => { if (list) list.remove(); list = null; cur = null; };

  function label(sel) { const o = sel.options[sel.selectedIndex]; return o && o.value !== "" ? o.text : ""; }

  function show(c, term) {
    const { sel, inp } = c;
    const words = term.toLowerCase().split(/\s+/).filter(Boolean);
    const all = [...sel.options].filter(o => !o.disabled && !(o.value === "" && words.length));
    let hits = all.filter(o => { const t = o.text.toLowerCase(); return words.every(w => t.includes(w)); });
    if (words.length) { const w = words[0]; hits.sort((a, b) => (b.text.toLowerCase().startsWith(w)) - (a.text.toLowerCase().startsWith(w))); }
    c.hits = hits.slice(0, MAX); c.idx = c.hits.length ? 0 : -1;
    if (!list) { list = document.createElement("div"); list.className = "cbl"; list.setAttribute("role", "listbox"); }
    (inp.closest("dialog") || document.body).appendChild(list);
    cur = c;
    const mark = t => { let h = esc(t); for (const w of words) h = h.replace(new RegExp("(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/&/g, "&amp;") + ")", "ig"), "<b>$1</b>"); return h; };
    list.innerHTML = c.hits.length ? c.hits.map((o, i) => `<div data-i="${i}" class="${i === c.idx ? "on" : ""}" role="option">${mark(o.text) || "&nbsp;"}</div>`).join("") + (hits.length > MAX ? `<div class="none">…${hits.length - MAX} more, keep typing</div>` : "") : `<div class="none">No match</div>`;
    const r = inp.getBoundingClientRect(), below = innerHeight - r.bottom;
    list.style.left = r.left + "px"; list.style.minWidth = r.width + "px"; list.style.maxWidth = Math.max(r.width, 520) + "px";
    if (below < 200 && r.top > below) { list.style.top = ""; list.style.bottom = (innerHeight - r.top + 2) + "px"; }
    else { list.style.bottom = ""; list.style.top = (r.bottom + 2) + "px"; }
  }

  function hl(c) { if (!list) return; list.querySelectorAll("[data-i]").forEach(d => d.classList.toggle("on", +d.dataset.i === c.idx)); list.querySelector(".on")?.scrollIntoView({ block: "nearest" }); }

  function pick(c, o) {
    const { sel, inp } = c; close();
    if (o && sel.value !== o.value) {
      desc.set.call(sel, o.value);
      sel.dispatchEvent(new Event("input", { bubbles: true }));
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (inp.isConnected) inp.value = label(sel);
  }

  function enhance(sel) {
    if (sel.dataset.cb || sel.multiple || sel.hasAttribute("data-nocombo") || (sel.options.length < MIN && !LOOKUP.test([sel.name, sel.dataset.k, sel.getAttribute("aria-label")].join(" ")))) return;
    sel.dataset.cb = 1;
    const wrap = document.createElement("span"); wrap.className = "cbx";
    const inp = document.createElement("input");
    inp.type = "text"; inp.autocomplete = "off"; inp.spellcheck = false;
    inp.placeholder = sel.options[0] && sel.options[0].value === "" ? sel.options[0].text : "Type to search…";
    inp.setAttribute("aria-label", sel.getAttribute("aria-label") || "Search");
    inp.setAttribute("role", "combobox");
    if (sel.required) { inp.required = true; sel.required = false; }
    inp.disabled = sel.disabled; inp.value = label(sel); inp.style.minWidth = sel.style.minWidth;
    sel.before(wrap); wrap.append(inp, sel);
    const c = { sel, inp, hits: [], idx: -1 };
    Object.defineProperty(sel, "value", { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); if (document.activeElement !== inp) inp.value = label(this); } });
    sel.addEventListener("change", () => { if (document.activeElement !== inp) inp.value = label(sel); });
    inp.addEventListener("focus", () => { inp.select(); show(c, ""); });
    inp.addEventListener("click", () => { if (!list) show(c, ""); });
    inp.addEventListener("input", () => show(c, inp.value));
    inp.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!list) return show(c, ""); const n = c.hits.length; if (!n) return; c.idx = (c.idx + (e.key === "ArrowDown" ? 1 : -1) + n) % n; hl(c); }
      else if (e.key === "Enter") { if (list && cur === c) { e.preventDefault(); pick(c, c.hits[c.idx]); } }
      else if (e.key === "Escape") { if (list) { e.preventDefault(); e.stopPropagation(); close(); inp.value = label(sel); } }
      else if (e.key === "Tab") { if (list && cur === c && inp.value !== label(sel) && c.hits[c.idx]) pick(c, c.hits[c.idx]); else close(); }
    });
    inp.addEventListener("blur", () => setTimeout(() => { if (cur === c) close(); if (inp.isConnected && document.activeElement !== inp) inp.value = label(sel); }, 150));
  }

  document.addEventListener("mousedown", e => {
    const d = e.target.closest?.(".cbl [data-i]");
    if (d && cur) { e.preventDefault(); pick(cur, cur.hits[+d.dataset.i]); }
    else if (list && !e.target.closest?.(".cbl") && e.target !== cur?.inp) close();
  }, true);
  addEventListener("scroll", e => { if (list && !e.target.closest?.(".cbl")) close(); }, true);
  addEventListener("resize", close);

  const scan = root => { if (root.tagName === "SELECT") enhance(root); else root.querySelectorAll?.("select:not([data-cb])").forEach(enhance); };
  new MutationObserver(ms => {
    for (const m of ms) {
      if (m.type === "attributes") { const s = m.target; if (s.dataset.cb) { const i = s.parentNode?.querySelector("input"); if (i) i.disabled = s.disabled; } continue; }
      m.addedNodes.forEach(n => n.nodeType === 1 && scan(n));
      if (m.target.tagName === "SELECT") { const s = m.target; if (s.dataset.cb) { const i = s.parentNode.querySelector("input"); if (i && document.activeElement !== i) i.value = label(s); } else enhance(s); }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  scan(document);
})();
