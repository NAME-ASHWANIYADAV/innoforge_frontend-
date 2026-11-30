/* GAUNTLET console SPA - no dependencies, hash router, artifact-driven.
   Every number on screen is read from an artifact; every action is a real run. */
"use strict";

/* ---------- tiny DOM + fetch helpers ---------- */
function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) n.setAttribute(k, v);
  }
  for (const c of children.flat(2)) {
    if (c === null || c === undefined || c === false) continue;
    n.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return n;
}

async function fetchJSON(path, opts) {
  /* Same-origin locally (INNOFORGE_API_BASE undefined); the deployed console
     sets it in config.js to reach the backend on its own origin. */
  const base = window.INNOFORGE_API_BASE || "";
  const r = await fetch(path.startsWith("/api/") ? base + path : path, opts);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `${r.status} on ${path}`);
  return body;
}

function copyBtn(text) {
  return el("button", {
    title: "Copy command",
    onclick: async (e) => {
      try { await navigator.clipboard.writeText(text); } catch { /* blocked */ }
      e.target.textContent = "Copied";
      setTimeout(() => (e.target.textContent = "Copy"), 1200);
    },
  }, "Copy");
}
const cmdRow = (cmd) => el("div", { class: "cmd" }, el("span", {}, cmd), copyBtn(cmd));
const chip = (text, tone = "") => el("span", { class: `chip ${tone}` }, text);
const toneOf = (ok) => (ok ? "ok" : "fail");
const fmtWhen = (iso) => (iso ? String(iso).replace("T", " ").replace("Z", " UTC") : "");
/* Numbers in a column must line up and carry the same precision, so a rate of
   exactly 1.0 prints "1.000" beside "0.778" rather than a bare "1". `places`
   forces that treatment on a value that happens to be integral. */
function fmtNum(v, places) {
  if (typeof v !== "number" || !isFinite(v)) return String(v);
  if (places !== undefined) return v.toFixed(places);
  if (!Number.isInteger(v)) return v.toFixed(v < 1 ? 3 : 2);
  return String(v);
}
const panel = (title, ...kids) => el("div", { class: "panel" }, el("h3", {}, title), ...kids);
const skeleton = () => el("div", { class: "skel" }, el("span"), el("span"), el("span"));

let APP_VERSION = "";
function pageFoot() {
  return el("div", { class: "page-foot" },
    el("span", {}, `INNOFORGE console${APP_VERSION ? " v" + APP_VERSION : ""}`),
    el("span", {}, "powered by the GAUNTLET pipeline"),
    el("span", {}, "built for the Innodata AI Hackathon 2026"));
}

/* click-to-sort for any rendered table: string-aware, number-aware */
function makeSortable(table) {
  const headers = table.querySelectorAll("thead th");
  headers.forEach((th, idx) => {
    th.classList.add("sortable");
    th.addEventListener("click", () => {
      const dir = th.classList.contains("asc") ? -1 : 1;
      headers.forEach((h) => h.classList.remove("asc", "desc"));
      th.classList.add(dir === 1 ? "asc" : "desc");
      const body = table.querySelector("tbody");
      const rows = [...body.rows];
      const key = (tr) => tr.cells[idx]?.textContent.trim() ?? "";
      const num = rows.every((tr) => key(tr) === "" || !isNaN(parseFloat(key(tr))));
      rows.sort((a, b) => dir * (num
        ? (parseFloat(key(a)) || 0) - (parseFloat(key(b)) || 0)
        : key(a).localeCompare(key(b))));
      body.replaceChildren(...rows);
    });
  });
  return table;
}

/* a launch button that shows its working state */
function busyButton(label, cls, fn) {
  const b = el("button", { class: cls }, label);
  b.addEventListener("click", async () => {
    const was = b.textContent;
    b.disabled = true; b.textContent = "Working…";
    try { await fn(); } finally { b.disabled = false; b.textContent = was; }
  });
  return b;
}
function kvTable(obj) {
  const rows = Object.entries(obj || {}).map(([k, v]) =>
    el("tr", {}, el("td", {}, k),
      el("td", {}, Array.isArray(v) ? v.join(", ")
        : (typeof v === "object" && v !== null) ? JSON.stringify(v) : String(v))));
  return el("table", { class: "kv" }, el("tbody", {}, rows));
}

/* ---------- toasts: job completions surface wherever you are ---------- */
const toastBox = el("div", { class: "toast-box" });
document.body.append(toastBox);
function toast(text, ok = true) {
  const t = el("div", { class: `toast ${ok ? "" : "fail"}`,
    onclick: () => { location.hash = "#/runs"; t.remove(); } }, text);
  toastBox.append(t);
  setTimeout(() => t.remove(), 6000);
}

/* ============================================================================
   APPLICATION SHELL
   The rail, the top bar and the one page-header slot. Pages render only into
   .page-body; everything a page used to draw about itself (numeral, h1, lede,
   breadcrumb) is declared once here and rendered by the shell.
   ========================================================================= */

/* Lucide icon paths, inlined at the sizes we use. Keeping the set in one
   object is what makes the iconography consistent - and keeps the console
   dependency-free, which the offline reproducibility claim depends on. */
const LUCIDE = {
  seal: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  "layout-dashboard": '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  "git-branch": '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
  package: '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  "book-open": '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  "check-check": '<path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/>',
  compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
  "sliders-horizontal": '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
  "file-text": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  menu: '<line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="18" y2="18"/>',
  "chevrons-left": '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/>',
  "chevrons-right": '<path d="m6 17 5-5-5-5"/><path d="m13 17 5-5-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  "chevron-left": '<path d="m15 18-6-6 6-6"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  "alert-triangle": '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  square: '<rect width="18" height="18" x="3" y="3" rx="2"/>',
  "external-link": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  "help-circle": '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  "git-commit": '<circle cx="12" cy="12" r="3"/><line x1="3" x2="9" y1="12" y2="12"/><line x1="15" x2="21" y1="12" y2="12"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  "list-tree": '<path d="M21 12h-8"/><path d="M21 6h-8"/><path d="M21 18h-8"/><path d="M3 6v4c0 1.1.9 2 2 2h3"/><path d="M3 10v6c0 1.1.9 2 2 2h3"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
};
function icon(name) {
  const span = el("span", { class: "ic", "aria-hidden": "true" });
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${LUCIDE[name] || ""}</svg>`;
  return span.firstElementChild;
}

/* The navigation architecture: four groups, no numbering. Route key, label,
   icon. The route key is also the data-nav value the router highlights. */
const NAV = [
  ["Workspace", [["home", "Workspace", "layout-dashboard"]]],
  ["Operations", [["pipeline", "Pipeline", "git-branch"],
                  ["runs", "Runs", "terminal"]]],
  ["Data", [["repos", "Repositories", "package"],
            ["ledger", "Ledger", "book-open"],
            ["claims", "Claims", "check-check"]]],
  ["System", [["method", "Method", "compass"],
              ["config", "Settings", "sliders-horizontal"]]],
];

/* One declaration per route: breadcrumb trail, page title, lede. `arg` is the
   path segment, so detail pages get their title without waiting for a fetch.
   Views may refine the lede afterwards with setPageHead(). */
function pageMeta(name, arg) {
  switch (name) {
    case "pipeline": return { title: "Pipeline",
      lede: "Track candidates through sourcing, validation, and certification." };
    case "runs": return { title: "Runs",
      lede: "Monitor executions and inspect results." };
    case "repos": return arg
      ? { title: arg, trail: [["Repositories", "#/repos"], [arg]],
          lede: "Profile, mining history and certified output for this repository." }
      : { title: "Repositories",
          lede: "Manage source repositories and their profiles." };
    case "ledger": return { title: "Ledger",
      lede: "Trace factory events, decisions, and outcomes." };
    case "claims": return { title: "Claims",
      lede: "Review claims, evidence, and validation outcomes." };
    case "method": return { title: "Method",
      lede: "How a task is convicted: the stages, their gates, and what fails them." };
    case "config": return { title: "Settings",
      lede: "Configure thresholds, models, and execution parameters." };
    case "about": return { title: "Submission", trail: [["Submission"]],
      lede: "The dossier as the judges receive it — served from the repository files, not retyped." };
    case "task": return { title: arg || "Task", mono: true,
      trail: [["Pipeline", "#/pipeline"], [arg || "Task", null, true]],
      lede: "Reading the certificate…" };
    default: return { title: "Workspace",
      lede: "Monitor factory activity and review recent outcomes." };
  }
}

/* --- page header + breadcrumb ------------------------------------------- */
function renderCrumbs(meta, name) {
  const box = document.getElementById("crumbs");
  const trail = meta.trail
    || [[typeof meta.title === "string" ? meta.title : "Workspace"]];
  const kids = [];
  trail.forEach(([label, href, mono], i) => {
    if (i) kids.push(el("span", { class: "sep", "aria-hidden": "true" }, "/"));
    kids.push(href
      ? el("a", { href }, label)
      : el("span", { class: `here${mono ? " mono" : ""}`, "aria-current": "page" }, label));
  });
  box.replaceChildren(...kids);
}

function setPageHead(meta) {
  const head = document.getElementById("pageHead");
  const title = el("h1", meta.hero ? { class: "hero-statement" } : (meta.mono ? { class: "mono-title" } : {}),
    meta.title);
  head.replaceChildren(
    el("div", { class: "head-main" }, title,
      ...(meta.lede ? [el("p", { class: "sub" }, meta.lede)] : []),
      ...(meta.actions ? [el("div", { class: "actions" }, meta.actions)] : [])),
    ...(meta.aside ? [el("div", { class: "head-aside" }, meta.aside)] : []));
}
/* a view calls this once its data is in, to replace the placeholder lede */
function refinePageHead(patch) {
  setPageHead({ ...CURRENT_META, ...patch });
}
let CURRENT_META = {};

/* --- the content container owns overflow, never the page ----------------
   Data tables are wider than a phone. The shell gives every table its own
   horizontal scroller so the page itself never scrolls sideways; a view can
   render a table whenever it likes and still get the behaviour. (The
   per-column stack-on-mobile pattern belongs to the page redesign.)        */
function wrapTables(scope) {
  for (const t of scope.querySelectorAll("table")) {
    if (t.parentElement?.classList.contains("table-scroll")) continue;
    const box = el("div", { class: "table-scroll" });
    t.replaceWith(box);
    box.append(t);
  }
}
function watchTables(node) {
  wrapTables(node);
  new MutationObserver(() => wrapTables(node))
    .observe(node, { childList: true, subtree: true });
}

/* --- rail: build, collapse, drawer -------------------------------------- */
function buildRail() {
  document.getElementById("brandMark").append(icon("seal"));
  const nav = document.getElementById("railNav");
  nav.replaceChildren(...NAV.map(([group, items]) =>
    el("div", { class: "nav-group" },
      el("span", { class: "nav-group-label" }, group.toUpperCase()),
      items.map(([key, label, ic]) =>
        el("a", {
          class: "nav-item", href: `#/${key}`, "data-nav": key, title: label,
        }, icon(ic), el("span", {}, label))))));

  const collapse = document.getElementById("railCollapse");
  collapse.append(icon("chevrons-left"));
  collapse.addEventListener("click", () => setRail(true));

  /* when collapsed, an expand control takes the toggle's place under the mark */
  const expand = el("button", {
    class: "icon-btn rail-expand", type: "button", id: "railExpand",
    title: "Expand sidebar", "aria-label": "Expand sidebar", "aria-controls": "rail",
    onclick: () => setRail(false),
  }, icon("chevrons-right"));
  document.getElementById("rail").querySelector(".rail-head").after(expand);

  document.querySelector(".search-trigger-icon").append(icon("search"));
  const open = document.getElementById("navOpen");
  open.append(icon("menu"));
  open.addEventListener("click", () => setDrawer(true));
  document.getElementById("scrim").addEventListener("click", () => setDrawer(false));
  /* a tap on any destination closes the drawer; the route change follows */
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) setDrawer(false); });
}

function setRail(collapsed) {
  document.documentElement.dataset.rail = collapsed ? "collapsed" : "expanded";
  document.getElementById("railCollapse").setAttribute("aria-expanded", String(!collapsed));
  try { localStorage.setItem("innoforge.rail", collapsed ? "collapsed" : "expanded"); }
  catch { /* storage blocked: the choice simply does not persist */ }
}

let DRAWER = false;
/* Widening past the drawer breakpoint turns the rail back into a fixed
   sidebar, which would leave a full-page scrim over a page with no drawer
   under it. Close it on the crossing rather than on a resize storm. */
window.matchMedia("(max-width: 1023px)").addEventListener("change", (e) => {
  if (!e.matches && DRAWER) setDrawer(false);
});
function setDrawer(open) {
  DRAWER = open;
  document.body.classList.toggle("drawer-open", open);
  document.getElementById("scrim").hidden = !open;
  document.getElementById("navOpen").setAttribute("aria-expanded", String(open));
  if (open) document.getElementById("railNav").querySelector("a")?.focus();
  else document.getElementById("navOpen").focus({ preventScroll: true });
}

/* --- command palette: searches loaded tasks and the sections ------------- */
let TASK_INDEX = [];        /* [{id, meta}] - filled from /api/pipeline */
let TASK_INDEX_STATE = "idle";   /* idle | loading | ready | failed */
let PALETTE = null;

async function loadTaskIndex() {
  if (TASK_INDEX.length) return TASK_INDEX;
  TASK_INDEX_STATE = "loading";
  try {
    const q = (await fetchJSON("/api/pipeline")).queues;
    TASK_INDEX = [
      ...q.certified.map((t) => ({ id: t.id, meta: "certified", href: `#/task/${t.id}` })),
      ...q.candidates.map((c) => ({ id: c.id, meta: "candidate", href: "#/pipeline" })),
      ...q.rejected.map((c) => ({ id: c.id, meta: c.reason || "rejected", href: "#/ledger" })),
    ];
    TASK_INDEX_STATE = "ready";
  } catch { TASK_INDEX = []; TASK_INDEX_STATE = "failed"; }
  return TASK_INDEX;
}

function openPalette() {
  if (PALETTE) { PALETTE.input.focus(); return; }
  const input = el("input", {
    type: "text", placeholder: "Search tasks and sections…",
    "aria-label": "Search tasks and sections", autocomplete: "off", spellcheck: "false",
    /* the arrow keys move a selection inside the listbox while focus stays in
       the input, so the active option has to be named for a screen reader */
    role: "combobox", "aria-expanded": "true", "aria-controls": "paletteList",
    "aria-autocomplete": "list",
  });
  const list = el("div", { class: "palette-list", role: "listbox", id: "paletteList" });
  const wrap = el("div", { class: "palette-wrap", role: "dialog", "aria-modal": "true",
    "aria-label": "Search" },
    el("div", { class: "palette" },
      el("div", { class: "palette-field" }, icon("search"), input, el("kbd", {}, "esc")),
      list,
      el("div", { class: "palette-foot" },
        el("span", {}, el("kbd", {}, "↑"), " ", el("kbd", {}, "↓"), " to move"),
        el("span", {}, el("kbd", {}, "enter"), " to open"))));
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) closePalette(); });
  document.body.append(wrap);
  PALETTE = { wrap, input, list, items: [], sel: 0 };
  input.addEventListener("input", () => fillPalette(input.value));
  fillPalette("");
  input.focus();
  loadTaskIndex().then(() => { if (PALETTE) fillPalette(PALETTE.input.value); });
}
function closePalette() {
  PALETTE?.wrap.remove();
  PALETTE = null;
  document.getElementById("searchTrigger").focus({ preventScroll: true });
}
function fillPalette(needle) {
  if (!PALETTE) return;
  const n = needle.trim().toLowerCase();
  const sections = NAV.flatMap(([, items]) => items)
    .filter(([, label]) => !n || label.toLowerCase().includes(n))
    .map(([key, label, ic]) => ({ name: label, meta: "section", href: `#/${key}`, ic }));
  const tasks = TASK_INDEX
    .filter((t) => !n || t.id.toLowerCase().includes(n))
    .slice(0, 24)
    .map((t) => ({ name: t.id, meta: t.meta, href: t.href, ic: "seal", mono: true }));
  const groups = [["Tasks", tasks], ["Sections", sections]].filter(([, rows]) => rows.length);
  PALETTE.items = groups.flatMap(([, rows]) => rows);
  PALETTE.sel = 0;
  if (!PALETTE.items.length) {
    /* "Loading" only while a load is genuinely in flight. A failed or
       legitimately empty index must say so, not spin forever. */
    PALETTE.input.removeAttribute("aria-activedescendant");
    PALETTE.list.replaceChildren(el("div", { class: "palette-empty" },
      TASK_INDEX.length ? `Nothing matches “${needle.trim()}”.`
        : TASK_INDEX_STATE === "loading" ? "Loading tasks…"
        : TASK_INDEX_STATE === "failed"
          ? "Task list unavailable — the pipeline endpoint did not answer. Sections are still searchable."
          : "No tasks yet. Sections are still searchable."));
    return;
  }
  let i = 0;
  PALETTE.input.setAttribute("aria-activedescendant", "palette-opt-0");
  PALETTE.list.replaceChildren(...groups.flatMap(([label, rows]) => [
    el("div", { class: "palette-group" }, label),
    ...rows.map((r) => {
      const idx = i++;
      return el("button", {
        class: "palette-item", type: "button", role: "option",
        id: `palette-opt-${idx}`,
        "aria-selected": String(idx === 0),
        onmousemove: () => selectPalette(idx),
        onclick: () => { location.hash = r.href; closePalette(); },
      }, icon(r.ic), el("span", { class: `name${r.mono ? " mono" : ""}` }, r.name),
         el("span", { class: "meta" }, r.meta));
    }),
  ]));
}
function selectPalette(idx) {
  if (!PALETTE || !PALETTE.items.length) return;
  const rows = PALETTE.list.querySelectorAll(".palette-item");
  PALETTE.sel = (idx + rows.length) % rows.length;
  rows.forEach((b, i) => b.setAttribute("aria-selected", String(i === PALETTE.sel)));
  PALETTE.input.setAttribute("aria-activedescendant", rows[PALETTE.sel].id);
  rows[PALETTE.sel].scrollIntoView({ block: "nearest" });
}

/* --- one global key handler (pages must not install their own) ----------- */
function isTyping(t) {
  return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
}
document.addEventListener("keydown", (e) => {
  if (PALETTE) {
    if (e.key === "Escape") { e.preventDefault(); closePalette(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); selectPalette(PALETTE.sel + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); selectPalette(PALETTE.sel - 1); }
    else if (e.key === "Enter") {
      e.preventDefault();
      PALETTE.list.querySelectorAll(".palette-item")[PALETTE.sel]?.click();
    } else if (e.key === "Tab") {
      /* it declares aria-modal, so Tab must not walk out of it into the page
         behind. The input is the only stop worth having - the options are
         driven by the arrow keys and announced through aria-activedescendant. */
      e.preventDefault();
      PALETTE.input.focus();
    }
    return;
  }
  if (e.key === "Escape" && DRAWER) { e.preventDefault(); setDrawer(false); return; }
  if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
  /* A modal or drawer is a modal context: the shell's own shortcuts must not
     fire underneath it, or "/" opens the palette on top of an open dialog and
     steals focus out of it. components.js owns Escape for those layers. */
  if (typeof OPEN_LAYERS !== "undefined" && OPEN_LAYERS.length) return;
  if (e.key === "/") { e.preventDefault(); openPalette(); }
  else if (e.key === "[") { e.preventDefault();
    setRail(document.documentElement.dataset.rail !== "collapsed"); }
});

/* ---------- router ---------- */
const VIEWS = {};
/* Bumped on every navigation. A view that awaits a slow fetch finishes after
   the user has already moved on, and would otherwise paint its body - and its
   page header - over the page now on screen. Pages can read isCurrent(token)
   to bail out of a late render of their own. */
let ROUTE_TOKEN = 0;
function isCurrent(token) { return token === ROUTE_TOKEN; }

async function route() {
  const token = ++ROUTE_TOKEN;
  const hash = location.hash || "#/home";
  const [, name, arg] = hash.split("/");
  const key = name || "home";

  /* A detail drawer belongs to the page that opened it. Following a link out
     of one must not leave the drawer, its scrim and the body scroll lock over
     the next page. */
  if (typeof closeAllLayers === "function") closeAllLayers();
  if (DRAWER) setDrawer(false);
  document.querySelectorAll("[data-nav]").forEach((a) => {
    const on = a.dataset.nav === key;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });

  const view = VIEWS[key] || VIEWS.home;
  const meta = pageMeta(VIEWS[key] ? key : "home", arg);
  CURRENT_META = meta;
  const label = typeof meta.title === "string" ? meta.title : "Workspace";
  document.title = `${label} — INNOFORGE`;
  renderCrumbs(meta, key);
  setPageHead(meta);

  const root = document.getElementById("pageBody");
  root.replaceChildren(skeleton());
  try {
    await view(root, arg);
    if (!isCurrent(token)) return;     /* the user navigated while we loaded */
    root.append(pageFoot());
  } catch (err) {
    if (!isCurrent(token)) return;
    /* The primary failure state for most routes, so it gets a real state with
       a retry rather than one line of raw text. */
    root.replaceChildren(errorState(
      `${label} could not be loaded`, err.message || String(err), rerender));
  }
  document.getElementById("view").focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}
window.addEventListener("hashchange", route);

/* Re-run the current route. Pages use this for an errorState's retry: calling
   the view function directly would replaceChildren() the body and so discard
   the footer route() appends after it, leaving the page subtly different
   after a recovery than before the failure. */
function rerender() { return route(); }

/* ---------- rail pulse + completion toasts ---------- */
const lastStatus = new Map();
async function railTick() {
  try {
    const data = await fetchJSON("/api/jobs");
    for (const j of data.jobs) {
      const prev = lastStatus.get(j.id);
      if (prev && (prev === "running" || prev === "queued")
          && j.status !== prev && j.status !== "queued" && j.status !== "running") {
        const exit = j.status === "failed" && j.returncode !== null
          ? ` (exit ${j.returncode})` : "";
        toast(`${j.kind} ${j.status}${exit}`, j.status === "succeeded");
      }
      lastStatus.set(j.id, j.status);
    }
    const live = data.jobs.filter((j) => j.status === "running" || j.status === "queued");
    document.getElementById("railJobs").replaceChildren(
      ...live.slice(0, 4).map((j) =>
        el("a", { class: "rail-job", href: "#/runs", title: `${j.kind} running` },
          el("span", { class: "dot run" }), el("span", { class: "label" }, `${j.kind} running`))));

    /* top bar: live work and deployment mode, both straight from the API */
    const pill = document.getElementById("topbarJobs");
    pill.hidden = live.length === 0;
    if (live.length) {
      const text = live.length === 1
        ? `${live[0].kind} running` : `${live.length} runs active`;
      pill.replaceChildren(icon("activity"), el("span", { class: "label" }, text));
      /* .label is hidden below 720px, so the link would otherwise have no
         accessible name at all on a phone */
      pill.setAttribute("aria-label", `${text} — open Runs`);
    }
    READ_ONLY = data.read_only === true;
    const mode = document.getElementById("topbarMode");
    mode.hidden = !data.read_only;
    if (data.read_only && !mode.childElementCount) {
      mode.replaceChildren(icon("eye"), el("span", {}, "Read-only"));
      mode.title = "This deployment serves the artifact snapshot; runs are launched from the local console.";
    }
  } catch { /* server restarting; stay quiet */ }
}
setInterval(railTick, 2000);

/* ---------- markdown / diff rendering (escaped before any tag insertion) -- */
function renderMarkdown(text) {
  const esc = (s) => s.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch]));
  const inline = (s) => s.replace(/`([^`]+)`/g, "<code>$1</code>")
                         .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  const lines = text.split("\n");
  let html = "", inCode = false, tableRows = [];
  const flushTable = () => {
    if (!tableRows.length) return;
    const cells = (row) => row.split("|").slice(1, -1).map((c) => inline(esc(c.trim())));
    const [head, ...rest] = tableRows;
    const body = rest.filter((r) => !/^\|[\s:|-]+\|$/.test(r.replace(/\s/g, "")));
    html += "<table><thead><tr>"
      + cells(head).map((c) => `<th>${c}</th>`).join("") + "</tr></thead><tbody>"
      + body.map((r) => "<tr>" + cells(r).map((c) => `<td>${c}</td>`).join("") + "</tr>").join("")
      + "</tbody></table>";
    tableRows = [];
  };
  for (const line of lines) {
    if (line.startsWith("```")) { flushTable(); html += inCode ? "</pre>" : "<pre>"; inCode = !inCode; continue; }
    if (inCode) { html += esc(line) + "\n"; continue; }
    if (line.trimStart().startsWith("|")) { tableRows.push(line.trim()); continue; }
    flushTable();
    let s = inline(esc(line));
    if (s.startsWith("&gt; ")) html += `<p><i>${s.slice(5)}</i></p>`;
    else if (s.startsWith("### ")) html += `<h3>${s.slice(4)}</h3>`;
    else if (s.startsWith("## ")) html += `<h2>${s.slice(3)}</h2>`;
    else if (s.startsWith("# ")) html += `<h1>${s.slice(2)}</h1>`;
    else if (s.startsWith("- ")) html += `<div>• ${s.slice(2)}</div>`;
    else html += s ? `<p>${s}</p>` : "";
  }
  if (inCode) html += "</pre>";
  flushTable();
  return html;
}

function renderDiff(text) {
  const pre = el("pre", {});
  for (const line of text.split("\n")) {
    const cls = line.startsWith("+") ? "d-add" : line.startsWith("-") ? "d-del"
      : line.startsWith("@@") ? "d-hunk" : "";
    pre.append(el("span", { class: cls }, line + "\n"));
  }
  return pre;
}

function numberedPre(text) {
  const pre = el("pre", { class: "numbered" });
  for (const line of text.split("\n")) {
    pre.append(el("span", { class: "line" }, line + "\n"));
  }
  return pre;
}

function repoOf(taskId) { return taskId.split("-")[0]; }

/* Set from /api/jobs on every poll. The cloud deployment serves the artifact
   snapshot and refuses writes, so a launch control there must explain itself
   rather than fire a POST and surface a 403. */
let READ_ONLY = false;
function isReadOnly() { return READ_ONLY; }

async function launchAndGo(kind, params) {
  if (READ_ONLY) {
    toast("This deployment is read-only: it serves the artifact snapshot. "
          + "Launch from a local checkout.", false);
    return;
  }
  try {
    await fetchJSON("/api/jobs", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, params }),
    });
    location.hash = "#/runs";
  } catch (err) { toast(err.message, false); }
}
