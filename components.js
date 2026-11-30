/* ============================================================================
   INNOFORGE component system
   ----------------------------------------------------------------------------
   Every page is built from these. The rules:

     * a component reads the design system, never a raw colour or pixel;
     * a component renders what it is given and invents nothing;
     * if a page needs a variant, add it here - never a one-off inline style.

   Loaded after app.js (which owns el(), icon(), fetchJSON and the shell) and
   before the page modules. Globals, deliberately: the console ships as plain
   scripts so it runs from a file:// copy with no build step, which the
   offline-reproducibility claim depends on.
   ========================================================================= */
"use strict";

/* ---------------------------------------------------------------- buttons --
   variant: primary | secondary | ghost | destructive
   size:    md (default) | sm
   onClick may return a promise; the button shows a spinner until it settles. */
function button(label, opts = {}) {
  const { variant = "secondary", size = "md", icon: ic, onClick,
          disabled = false, title, type = "button", full = false } = opts;
  const b = el("button", {
    class: `btn btn-${variant}${size === "sm" ? " btn-sm" : ""}${full ? " btn-full" : ""}`,
    type, title: title || null, disabled: disabled ? "" : null,
  });
  if (ic) b.append(icon(ic));
  const text = el("span", { class: "btn-label" }, label);
  b.append(text);
  if (onClick) {
    b.addEventListener("click", async (e) => {
      const out = onClick(e);
      if (!out || typeof out.then !== "function") return;
      b.disabled = true;
      b.classList.add("is-loading");
      b.prepend(el("span", { class: "spinner", "aria-hidden": "true" }));
      try { await out; } finally {
        b.disabled = disabled;
        b.classList.remove("is-loading");
        b.querySelector(".spinner")?.remove();
      }
    });
  }
  return b;
}

/* An icon-only control. `label` is required: it is the accessible name. */
function iconButton(name, label, opts = {}) {
  const { onClick, variant = "", size = "md", pressed } = opts;
  const b = el("button", {
    class: `icon-btn${variant ? " icon-btn-" + variant : ""}${size === "sm" ? " icon-btn-sm" : ""}`,
    type: "button", title: label, "aria-label": label,
    "aria-pressed": pressed === undefined ? null : String(pressed),
  }, icon(name));
  if (onClick) b.addEventListener("click", onClick);
  return b;
}

/* ------------------------------------------------------------- section --- */
/* A heading inside a page. `actions` sit on the same baseline, right. */
function sectionHeader(title, opts = {}) {
  const { count, description, actions, level = "h2", id } = opts;
  return el("div", { class: "section-head" },
    el("div", { class: "section-head-main" },
      /* the level has to carry into the class: .section-title hard-codes a
         size, which beats the bare h3 rule, so an h3 section header was
         rendering at exactly the h2 size it was meant to sit under */
      el(level, { class: `section-title section-title-${level}`, id: id || null }, title,
        count === undefined || count === null ? null
          : el("span", { class: "section-count" }, String(count))),
      description ? el("p", { class: "section-desc" }, description) : null),
    actions && actions.length ? el("div", { class: "section-actions" }, actions) : null);
}

/* ------------------------------------------------------------- surfaces --- */
/* A plain bordered surface. Use sparingly: a table does not need a card. */
function card(...kids) { return el("div", { class: "card" }, ...kids); }

/* ---------------------------------------------------------------- status ---
   One vocabulary for the whole product. Anything not in this table renders
   neutral rather than guessing a colour. */
const STATUS = {
  certified: { tone: "ok", label: "Certified", dot: true },
  verified: { tone: "ok", label: "Verified", dot: true },
  accepted: { tone: "ok", label: "Accepted", dot: true },
  match: { tone: "ok", label: "Match", dot: true },
  healthy: { tone: "ok", label: "Healthy", dot: true },
  succeeded: { tone: "ok", label: "Succeeded", dot: true },
  passed: { tone: "ok", label: "Pass", dot: false },
  clean: { tone: "ok", label: "Clean", dot: true },

  running: { tone: "run", label: "Running", dot: true, pulse: true },
  processing: { tone: "run", label: "Processing", dot: true, pulse: true },
  queued: { tone: "info", label: "Queued", dot: true },
  pending: { tone: "info", label: "Pending", dot: true },

  warning: { tone: "warn", label: "Warning", dot: true },
  unaudited: { tone: "warn", label: "Unaudited", dot: true },
  cancelled: { tone: "warn", label: "Cancelled", dot: true },
  unclaimed: { tone: "warn", label: "Unclaimed", dot: true },
  advisory: { tone: "warn", label: "Advisory", dot: true },

  rejected: { tone: "fail", label: "Rejected", dot: true },
  failed: { tone: "fail", label: "Failed", dot: true },
  mismatch: { tone: "fail", label: "Mismatch", dot: true },
  error: { tone: "fail", label: "Error", dot: true },
};

/* A badge. `key` picks the vocabulary entry; `text` overrides the label. */
function statusBadge(key, text, opts = {}) {
  const k = String(key || "").toLowerCase();
  const s = STATUS[k] || { tone: "muted", label: key, dot: false };
  const { mono = false, title } = opts;
  return el("span", {
    class: `badge badge-${s.tone}${mono ? " mono" : ""}`, title: title || null,
  }, s.dot ? el("span", { class: `dot${s.pulse ? " pulse" : ""}` }) : null,
     el("span", {}, text === undefined ? s.label : String(text)));
}

/* A bare dot plus text, for dense rows where a badge would be too loud. */
function statusIndicator(key, text) {
  const s = STATUS[String(key || "").toLowerCase()] || { tone: "muted" };
  return el("span", { class: `status-ind tone-${s.tone}` },
    el("span", { class: `dot${s.pulse ? " pulse" : ""}` }),
    el("span", {}, text === undefined ? (s.label || key) : String(text)));
}

/* --------------------------------------------------------------- metrics --- */
/* One number with its label. `tone` colours the number; `hint` is a tooltip. */
function metric(value, label, opts = {}) {
  const { tone = "", hint, sub, href } = opts;
  const body = [
    el("div", { class: `metric-value${tone ? " tone-" + tone : ""}` },
      value === null || value === undefined ? "—" : String(value)),
    el("div", { class: "metric-label" }, label),
    sub ? el("div", { class: "metric-sub" }, sub) : null,
  ];
  return href
    ? el("a", { class: "metric metric-link", href, title: hint || null }, body)
    : el("div", { class: "metric", title: hint || null }, body);
}
function metricRow(...metrics) {
  return el("div", { class: "metric-row" }, metrics.flat().filter(Boolean));
}

/* ----------------------------------------------------------------- input --- */
function searchInput(opts = {}) {
  const { placeholder = "Search…", value = "", onInput, label = "Search", hint } = opts;
  const input = el("input", {
    class: "input", type: "search", placeholder, value,
    "aria-label": label, autocomplete: "off", spellcheck: "false",
  });
  const clear = iconButton("x", "Clear search", {
    size: "sm",
    onClick: () => { input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); input.focus(); },
  });
  clear.classList.add("input-clear");
  const wrap = el("div", { class: "input-wrap input-search" },
    el("span", { class: "input-icon" }, icon("search")), input, clear,
    hint ? el("kbd", { class: "input-kbd" }, hint) : null);
  const sync = () => wrap.classList.toggle("has-value", input.value !== "");
  input.addEventListener("input", () => { sync(); onInput?.(input.value); });
  sync();
  wrap.input = input;
  return wrap;
}

/* A <select> styled as a filter. options: [[value, label], …] */
function filterSelect(label, options, opts = {}) {
  const { value = "", onChange, allLabel } = opts;
  const sel = el("select", { class: "select", "aria-label": label });
  if (allLabel) sel.append(el("option", { value: "" }, allLabel));
  for (const [v, l] of options) {
    const o = el("option", { value: v }, l);
    if (v === value) o.selected = true;
    sel.append(o);
  }
  sel.addEventListener("change", () => onChange?.(sel.value));
  const wrap = el("label", { class: "filter-select" },
    el("span", { class: "filter-select-label" }, label), sel);
  wrap.select = sel;
  return wrap;
}

/* A date-window filter. Relative windows rather than two date pickers: the
   data is a few dozen rows spanning days, so "last 7 days" is the question
   people actually ask, and it cannot be filled in wrongly. `value` is one of
   the WINDOW keys; matchWindow() applies it to an epoch-seconds number or an
   ISO string, which is every timestamp shape the API returns. */
const DATE_WINDOWS = [
  ["", "Any time"],
  ["24h", "Last 24 hours"],
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
];
const WINDOW_MS = { "24h": 864e5, "7d": 6048e5, "30d": 2592e6 };

function dateFilter(opts = {}) {
  const { label = "Date", value = "", onChange } = opts;
  return filterSelect(label, DATE_WINDOWS, { value, onChange });
}
/* true when `value` falls inside the window; an unparseable or missing
   timestamp is EXCLUDED by a window and INCLUDED by "any time", so a row with
   no date never silently claims to be recent. */
function matchWindow(value, window) {
  if (!window) return true;
  const span = WINDOW_MS[window];
  if (!span || value === null || value === undefined || value === "") return false;
  const ms = typeof value === "number"
    ? value * 1000
    : Date.parse(String(value).replace(" ", "T"));
  if (!ms || isNaN(ms)) return false;
  return Date.now() - ms <= span;
}

/* A row of mutually exclusive chips. values: [[value, label, count?], …] */
function segmented(values, opts = {}) {
  const { value = "", onChange, ariaLabel = "Filter" } = opts;
  const box = el("div", { class: "segmented", role: "tablist", "aria-label": ariaLabel });
  for (const [v, l, count] of values) {
    const b = el("button", {
      class: `seg${v === value ? " on" : ""}`, type: "button", role: "tab",
      "aria-selected": String(v === value),
      onclick: () => {
        box.querySelectorAll(".seg").forEach((x) => {
          x.classList.toggle("on", x === b);
          x.setAttribute("aria-selected", String(x === b));
        });
        onChange?.(v);
      },
    }, el("span", {}, l));
    if (count !== undefined && count !== null) b.append(el("span", { class: "seg-count" }, String(count)));
    box.append(b);
  }
  return box;
}

/* The bar above a table: search on the left, filters and actions on the
   right, and a live "clear filters" affordance when anything is set. */
function tableToolbar(opts = {}) {
  const { search, filters = [], actions = [], onClear, active = 0 } = opts;
  return el("div", { class: "toolbar" },
    search || null,
    el("div", { class: "toolbar-filters" }, filters.filter(Boolean),
      active > 0 && onClear
        ? button(`Clear filters (${active})`, { variant: "ghost", size: "sm", icon: "x", onClick: onClear })
        : null),
    actions.length ? el("div", { class: "toolbar-actions" }, actions) : null);
}

/* ----------------------------------------------------------------- table ---
   dataTable({columns, rows, …}) renders a complete table: sticky header,
   click-to-sort, row selection, pagination and the three non-happy states.

   columns: [{ key, label, align?, mono?, width?, sort?: false|fn, render?(row) }]
   rows:    the data array (objects)
   Options: onRowClick, selectedId, rowId(row), page size, empty/error/loading.  */
function dataTable(opts) {
  const {
    columns, rows = [], onRowClick, rowId = (r) => r.id,
    selectedId = null, pageSize = 0, sort: initialSort = null,
    empty, error = null, loading = false, dense = false, caption,
  } = opts;

  if (loading) return loadingSkeleton({ rows: 5 });
  if (error) return errorState(error.title || "Could not load this table", error.detail, error.retry);
  if (!rows.length) return empty || emptyState({ title: "Nothing here yet" });

  let sortKey = initialSort?.key ?? null;
  let sortDir = initialSort?.dir ?? 1;
  let page = 0;

  const host = el("div", { class: "table-host" });
  const table = el("table", { class: `data-table${dense ? " dense" : ""}` });
  const thead = el("thead", {});
  const tbody = el("tbody", {});
  /* Native append() stringifies null into a "null" text node - unlike el(),
     which filters it. Only append the caption when there is one. */
  if (caption) table.append(el("caption", {}, caption));
  table.append(thead, tbody);
  const scroller = el("div", { class: "table-scroll table-scroll-owned" }, table);
  const footer = el("div", { class: "table-foot" });
  host.append(scroller, footer);

  const sortable = (c) => c.sort !== false;
  const valueOf = (c, r) => {
    if (typeof c.sort === "function") return c.sort(r);
    const v = r[c.key];
    return v === null || v === undefined ? "" : v;
  };

  function head() {
    thead.replaceChildren(el("tr", {}, columns.map((c) => {
      const th = el("th", {
        class: `${c.align === "right" ? "ta-r" : c.align === "center" ? "ta-c" : ""}`
               + (sortable(c) ? " sortable" : ""),
        style: c.width ? `width:${c.width}` : null,
        scope: "col",
        "aria-sort": sortKey === c.key ? (sortDir === 1 ? "ascending" : "descending") : null,
      }, c.label);
      if (sortable(c)) {
        th.classList.toggle("asc", sortKey === c.key && sortDir === 1);
        th.classList.toggle("desc", sortKey === c.key && sortDir === -1);
        th.tabIndex = 0;
        const go = () => {
          sortDir = sortKey === c.key ? -sortDir : 1;
          sortKey = c.key; page = 0; head(); body();
        };
        th.addEventListener("click", go);
        th.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); }
        });
      }
      return th;
    })));
  }

  function sorted() {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col) return rows;
    const num = rows.every((r) => {
      const v = valueOf(col, r);
      return v === "" || typeof v === "number" || !isNaN(parseFloat(v));
    });
    return [...rows].sort((a, b) => {
      const x = valueOf(col, a), y = valueOf(col, b);
      return sortDir * (num ? (parseFloat(x) || 0) - (parseFloat(y) || 0)
                            : String(x).localeCompare(String(y)));
    });
  }

  function body() {
    const all = sorted();
    const slice = pageSize ? all.slice(page * pageSize, (page + 1) * pageSize) : all;
    tbody.replaceChildren(...slice.map((r) => {
      const id = rowId(r);
      const tr = el("tr", {
        class: (onRowClick ? "rowlink" : "") + (id && id === selectedId ? " selected" : ""),
        tabindex: onRowClick ? "0" : null,
      }, columns.map((c) => el("td", {
        class: `${c.align === "right" ? "ta-r" : c.align === "center" ? "ta-c" : ""}`
               + (c.mono ? " mono" : ""),
        "data-label": c.label,
      }, c.render ? c.render(r) : (r[c.key] ?? "—"))));
      if (onRowClick) {
        tr.addEventListener("click", (e) => {
          if (e.target.closest("a, button, input, select")) return;
          onRowClick(r, tr);
        });
        tr.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); onRowClick(r, tr); }
        });
      }
      return tr;
    }));
    foot(all.length);
  }

  function foot(total) {
    if (!pageSize || total <= pageSize) { footer.replaceChildren(); return; }
    footer.replaceChildren(pagination({
      page, pageSize, total,
      onPage: (p) => { page = p; body(); scroller.scrollTop = 0; },
    }));
  }

  head(); body();
  host.setSelected = (id) => {
    tbody.querySelectorAll("tr").forEach((tr, i) => {
      const r = (pageSize ? sorted().slice(page * pageSize, (page + 1) * pageSize) : sorted())[i];
      tr.classList.toggle("selected", r && rowId(r) === id);
    });
  };
  return host;
}

function pagination({ page, pageSize, total, onPage }) {
  const pages = Math.ceil(total / pageSize);
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return el("div", { class: "pagination" },
    el("span", { class: "pagination-count" }, `${from}–${to} of ${total}`),
    el("div", { class: "pagination-controls" },
      iconButton("chevrons-left", "First page", { size: "sm", onClick: () => onPage(0) }),
      iconButton("chevron-left", "Previous page", { size: "sm", onClick: () => onPage(Math.max(0, page - 1)) }),
      el("span", { class: "pagination-page" }, `${page + 1} / ${pages}`),
      iconButton("chevron-right", "Next page", { size: "sm", onClick: () => onPage(Math.min(pages - 1, page + 1)) }),
      iconButton("chevrons-right", "Last page", { size: "sm", onClick: () => onPage(pages - 1) })));
}

/* ------------------------------------------------------------------ tabs --- */
/* tabs([[key,label,count?],…], {value, onChange}) - a controlled tab bar. */
function tabs(items, opts = {}) {
  const { value, onChange, ariaLabel = "Sections" } = opts;
  const bar = el("div", { class: "tabs", role: "tablist", "aria-label": ariaLabel });
  items.forEach(([key, label, count]) => {
    const b = el("button", {
      class: `tab${key === value ? " active" : ""}`, type: "button", role: "tab",
      "aria-selected": String(key === value),
      onclick: () => onChange?.(key),
    }, el("span", {}, label));
    if (count !== undefined && count !== null) b.append(el("span", { class: "tab-count" }, String(count)));
    bar.append(b);
  });
  bar.addEventListener("keydown", (e) => {
    const bs = [...bar.querySelectorAll(".tab")];
    const i = bs.indexOf(document.activeElement);
    if (i < 0) return;
    if (e.key === "ArrowRight") { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
    if (e.key === "ArrowLeft") { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
  });
  /* Move the selection WITHOUT rebuilding. Callers used to re-render the bar
     from inside its own onChange, which destroyed the button that had just
     been clicked: focus fell to <body> and the arrow keys above then had no
     starting point, so keyboard tab navigation worked exactly once. */
  bar.setValue = (key) => {
    bar.querySelectorAll(".tab").forEach((b, i) => {
      const on = items[i] && items[i][0] === key;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    });
  };
  /* Update one tab's count in place, for a count that arrives after a fetch. */
  bar.setCount = (key, count) => {
    const i = items.findIndex(([k]) => k === key);
    const b = bar.querySelectorAll(".tab")[i];
    if (!b) return;
    let slot = b.querySelector(".tab-count");
    if (count === undefined || count === null) { slot?.remove(); return; }
    if (!slot) { slot = el("span", { class: "tab-count" }); b.append(slot); }
    slot.textContent = String(count);
  };
  return bar;
}

/* --------------------------------------------------------------- tooltip --- */
/* A hint attached to any element. Uses the native title for the long tail and
   a styled bubble for pointer users; no library, no positioning engine. */
function withTooltip(node, text) {
  node.classList.add("has-tip");
  node.setAttribute("data-tip", text);
  if (!node.title) node.title = text;
  return node;
}
/* The small circled "?" that explains a term in place. */
function infoTip(text) {
  return withTooltip(
    el("span", { class: "info-tip", tabindex: "0", role: "note", "aria-label": text }, "?"),
    text);
}

/* ----------------------------------------------------------------- modal --- */
/* modal({title, body, actions, onClose, size}) - returns {close}. */
let OPEN_LAYERS = [];
function modal({ title, body, actions = [], onClose, size = "md", description }) {
  const prevFocus = document.activeElement;
  /* `silent` is used by closeAllLayers() on navigation: tear the layer down
     without restoring focus into a page that is being replaced, and without
     firing onClose, which callers use to react to a user dismissal. */
  const close = (silent) => {
    wrap.remove();
    OPEN_LAYERS = OPEN_LAYERS.filter((l) => l !== layer);
    if (!OPEN_LAYERS.length) document.body.classList.remove("layer-open");
    if (silent === true) return;
    prevFocus?.focus?.({ preventScroll: true });
    onClose?.();
  };
  const titleId = "modal-title";
  const wrap = el("div", { class: "overlay", role: "dialog", "aria-modal": "true",
    "aria-labelledby": title ? titleId : null },
    el("div", { class: `modal modal-${size}` },
      title ? el("div", { class: "modal-head" },
        el("h2", { class: "modal-title", id: titleId }, title),
        iconButton("x", "Close", { onClick: close })) : null,
      description ? el("p", { class: "modal-desc" }, description) : null,
      el("div", { class: "modal-body" }, body),
      actions.length ? el("div", { class: "modal-foot" }, actions) : null));
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); });
  const layer = { close, node: wrap };
  OPEN_LAYERS.push(layer);
  document.body.classList.add("layer-open");
  document.body.append(wrap);
  focusFirst(wrap);
  return layer;
}

/* ---------------------------------------------------------------- drawer ---
   The right-hand detail surface. Opening a second drawer replaces the first,
   so the stack never grows. The page behind stays rendered and scrolled. */
let DRAWER_LAYER = null;
function detailDrawer({ title, subtitle, body, actions = [], onClose, width = "md", badge }) {
  /* Read the return target BEFORE tearing down any open drawer. Closing one
     first moves focus, so a drawer opened from inside another drawer used to
     capture that drawer's dying node and leave focus nowhere on close.
     Inherit the previous drawer's target instead: the row that started the
     chain is where the reader should land. */
  const prevFocus = DRAWER_LAYER ? DRAWER_LAYER.prevFocus : document.activeElement;
  DRAWER_LAYER?.close(true);
  const close = (silent) => {
    wrap.classList.remove("open");
    const done = () => { wrap.remove(); };
    setTimeout(done, 180);
    if (DRAWER_LAYER === layer) DRAWER_LAYER = null;
    OPEN_LAYERS = OPEN_LAYERS.filter((l) => l !== layer);
    if (!OPEN_LAYERS.length) document.body.classList.remove("layer-open");
    if (!silent) { prevFocus?.focus?.({ preventScroll: true }); onClose?.(); }
  };
  const titleId = "drawer-title";
  const panel = el("aside", { class: `drawer drawer-${width}`, role: "dialog",
    "aria-modal": "true", "aria-labelledby": titleId },
    el("header", { class: "drawer-head" },
      el("div", { class: "drawer-head-main" },
        el("div", { class: "drawer-eyebrow" },
          subtitle ? el("span", {}, subtitle) : null, badge || null),
        el("h2", { class: "drawer-title", id: titleId }, title)),
      iconButton("x", "Close details", { onClick: () => close() })),
    el("div", { class: "drawer-body" }, body),
    actions.length ? el("footer", { class: "drawer-foot" }, actions) : null);
  const wrap = el("div", { class: "drawer-wrap" },
    el("div", { class: "drawer-scrim", onclick: () => close() }), panel);
  document.body.append(wrap);
  document.body.classList.add("layer-open");
  requestAnimationFrame(() => wrap.classList.add("open"));
  const layer = { close, node: wrap, panel, prevFocus };
  DRAWER_LAYER = layer;
  OPEN_LAYERS.push(layer);
  focusFirst(panel);
  return layer;
}

/* A collapsible block for the technical detail inside a drawer. */
function disclosure(summaryText, content, opts = {}) {
  const { open = false, count } = opts;
  const d = el("details", { class: "disclosure", open: open ? "" : null },
    el("summary", {},
      el("span", { class: "disclosure-title" }, summaryText),
      count === undefined || count === null ? null
        : el("span", { class: "disclosure-count" }, String(count))),
    el("div", { class: "disclosure-body" }, content));
  return d;
}

/* A label/value list - the drawer's workhorse. pairs: [[label, value], …] */
function defList(pairs, opts = {}) {
  const { mono = false } = opts;
  return el("dl", { class: `deflist${mono ? " mono-values" : ""}` },
    pairs.filter(Boolean).map(([k, v]) => [
      el("dt", {}, k),
      el("dd", {}, v === null || v === undefined || v === "" ? "—" : v),
    ]).flat());
}

/* Dismiss every open modal and drawer. The router calls this on navigation:
   a layer belongs to the page that opened it, and a link inside one would
   otherwise leave the layer and the body scroll lock over the next page. */
function closeAllLayers() {
  for (const layer of [...OPEN_LAYERS].reverse()) {
    try { layer.close(true); } catch { /* already detached */ }
  }
  OPEN_LAYERS = [];
  DRAWER_LAYER = null;
  document.body.classList.remove("layer-open");
}

function focusFirst(scope) {
  const f = scope.querySelector(
    "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])");
  f?.focus({ preventScroll: true });
}
/* Escape closes the topmost layer; Tab is kept inside it. */
document.addEventListener("keydown", (e) => {
  if (!OPEN_LAYERS.length) return;
  const top = OPEN_LAYERS[OPEN_LAYERS.length - 1];
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); top.close(); return; }
  if (e.key !== "Tab") return;
  const scope = top.panel || top.node;
  const items = [...scope.querySelectorAll(
    "button, [href], input, select, textarea, details > summary, [tabindex]:not([tabindex='-1'])")]
    .filter((n) => n.offsetParent !== null && !n.disabled);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}, true);

/* ----------------------------------------------------------------- states --
   An empty state must say what the section is, why it is empty, and what to
   do next. The signature enforces it. */
function emptyState({ title, why, next, action, icon: ic = "inbox" }) {
  return el("div", { class: "state state-empty" },
    el("span", { class: "state-icon" }, icon(ic)),
    el("h3", { class: "state-title" }, title),
    why ? el("p", { class: "state-text" }, why) : null,
    next ? el("p", { class: "state-next" }, next) : null,
    action ? el("div", { class: "state-action" }, action) : null);
}

function errorState(title, detail, retry) {
  return el("div", { class: "state state-error" },
    el("span", { class: "state-icon" }, icon("alert-triangle")),
    el("h3", { class: "state-title" }, title),
    detail ? el("p", { class: "state-text mono" }, String(detail)) : null,
    retry ? el("div", { class: "state-action" },
      button("Try again", { variant: "secondary", icon: "refresh", onClick: retry })) : null);
}

function loadingSkeleton({ rows = 3, variant = "rows" } = {}) {
  if (variant === "metrics") {
    return el("div", { class: "metric-row" },
      Array.from({ length: rows }, () => el("div", { class: "skel-block skel-metric" })));
  }
  return el("div", { class: "skel-table", "aria-busy": "true", "aria-live": "polite" },
    Array.from({ length: rows }, (_, i) =>
      el("div", { class: "skel-row", style: `--i:${i}` },
        el("span", { class: "skel-block w-30" }),
        el("span", { class: "skel-block w-20" }),
        el("span", { class: "skel-block w-15" }),
        el("span", { class: "skel-block w-25" }))));
}

/* -------------------------------------------------------------- timeline --- */
/* items: [{when, title, detail?, tone?, href?}] - newest first by convention. */
function activityTimeline(items, opts = {}) {
  const { max = 0 } = opts;
  const rows = max ? items.slice(0, max) : items;
  return el("ol", { class: "timeline" }, rows.map((it) => {
    const s = STATUS[String(it.tone || "").toLowerCase()];
    const inner = [
      el("span", { class: `timeline-dot tone-${s ? s.tone : "muted"}` }),
      el("div", { class: "timeline-main" },
        el("div", { class: "timeline-title" }, it.title),
        it.detail ? el("div", { class: "timeline-detail" }, it.detail) : null),
      el("time", { class: "timeline-when" }, it.when),
    ];
    return el("li", { class: "timeline-item" },
      it.href ? el("a", { class: "timeline-link", href: it.href }, inner) : inner);
  }));
}

/* --------------------------------------------------------- pipeline stage ---
   The horizontal workflow strip. stages: [{key,label,count?,note?,state?}]
   state: done | active | idle. `onSelect` makes the stages selectable.      */
function pipelineStages(stages, opts = {}) {
  const { onSelect, selected, compact = false } = opts;
  const box = el("div", { class: `stage-strip${compact ? " compact" : ""}` });
  stages.forEach((s, i) => {
    if (i) box.append(el("span", { class: "stage-arrow", "aria-hidden": "true" }, icon("chevron-right")));
    const inner = [
      el("span", { class: "stage-label" }, s.label),
      s.count === undefined || s.count === null ? null
        : el("span", { class: "stage-count" }, String(s.count)),
      s.note ? el("span", { class: "stage-note" }, s.note) : null,
    ];
    const cls = `stage stage-${s.state || "idle"}${s.key === selected ? " selected" : ""}`;
    box.append(onSelect
      ? el("button", { class: cls, type: "button", "aria-pressed": String(s.key === selected),
          onclick: () => onSelect(s.key) }, inner)
      : el("div", { class: cls }, inner));
  });
  return box;
}

/* --------------------------------------------------- configuration table ---
   Read-only config rendering. `data` is nested YAML; keys are flattened to
   dotted paths so a search can match them and a judge can quote them.      */
function flattenConfig(data, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(data || {})) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) out.push(...flattenConfig(v, path));
    else out.push({ key: path, value: v, group: prefix || "general" });
  }
  return out;
}
function formatConfigValue(v) {
  if (Array.isArray(v)) return v.join(", ");
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "on" : "off";
  return String(v);
}
function configurationTable(entries, opts = {}) {
  const { describe = () => "", emptyNode } = opts;
  if (!entries.length) return emptyNode || emptyState({
    title: "No parameters match",
    why: "The search filtered out every key in this file.",
    next: "Clear the search to see the whole file.",
  });
  return dataTable({
    dense: true,
    columns: [
      { key: "key", label: "Parameter", mono: true, width: "34%" },
      { key: "value", label: "Value", mono: true, width: "22%",
        render: (r) => formatConfigValue(r.value) },
      { key: "desc", label: "Meaning", sort: false,
        render: (r) => describe(r.key) || el("span", { class: "faint" }, "—") },
    ],
    rows: entries,
    rowId: (r) => r.key,
  });
}

/* ------------------------------------------------------------ gate table ---
   The gate evaluations from GET /api/task/<id>: [{name, value, threshold,
   passed, note}]. Both the certificate page and the Pipeline drawer render
   this, and they had drifted into two implementations with different column
   words ("Value" vs "Measured", "Result" vs "Pass") and different number
   formatting for the same field. One component, one vocabulary.

   `narrow` stacks the note under the gate name for a drawer; the wide form
   gives the note its own column. */
function gateTable(gates, opts = {}) {
  const { narrow = false } = opts;
  const value = (v) => formatConfigValue(typeof v === "number" ? fmtNum(v) : v);
  const columns = [
    { key: "name", label: "Gate", mono: !narrow, width: narrow ? "34%" : "18%",
      render: narrow
        ? (g) => el("span", { class: "cell-stack" },
            el("span", { class: "mono" }, g.name),
            g.note ? el("span", { class: "cell-sub" }, g.note) : null)
        : undefined },
    { key: "value", label: "Measured", mono: true, width: narrow ? null : "16%",
      render: (g) => value(g.value) },
    { key: "threshold", label: "Threshold", mono: true, width: narrow ? null : "24%",
      render: (g) => value(g.threshold) },
    { key: "passed", label: "Result", align: "center", width: narrow ? null : "10%",
      sort: (g) => (g.passed ? 1 : 0),
      render: (g) => statusBadge(g.passed ? "passed" : "failed", g.passed ? "Pass" : "Fail") },
  ];
  if (!narrow) {
    columns.push({ key: "note", label: "Note", sort: false,
      render: (g) => (g.note
        ? el("span", { class: "faint wrap" }, g.note)
        : el("span", { class: "faint" }, "—")) });
  }
  return dataTable({
    dense: true, columns, rows: gates || [], rowId: (g) => g.name,
    caption: "Every gate the certificate records, with the value measured and the threshold it had to meet.",
    empty: emptyState({
      title: "No gates recorded",
      why: "The certificate carries no gate table, so there is nothing to check.",
      next: "Re-run the forge for this task to write one.",
      icon: "shield",
    }),
  });
}

/* ------------------------------------------------------------ log viewer ---
   Monospace, level-coloured, searchable, collapsed to its tail by default so
   a 20k-line run log never floods the page. */
function logViewer(text, opts = {}) {
  const { tail = 200, title = "Log", follow = false, onFollow } = opts;
  const all = String(text || "").replace(/\s+$/, "").split("\n");
  let expanded = all.length <= tail;
  let needle = "";

  const pre = el("pre", { class: "log-pre", tabindex: "0" });
  const meta = el("span", { class: "log-meta" });
  const search = el("input", { class: "input input-bare", type: "search",
    placeholder: "Filter lines…", "aria-label": "Filter log lines" });
  search.addEventListener("input", () => { needle = search.value.toLowerCase(); paint(); });

  const toggle = button(expanded ? "Show tail only" : `Show all ${all.length} lines`,
    { variant: "ghost", size: "sm",
      onClick: () => {
        expanded = !expanded;
        toggle.querySelector(".btn-label").textContent =
          expanded ? "Show tail only" : `Show all ${all.length} lines`;
        paint();
      } });

  function level(line) {
    const l = line.toLowerCase();
    if (/\b(error|traceback|fatal|failed|exception)\b/.test(l)) return "err";
    if (/\b(warn|warning|advisory|skipped)\b/.test(l)) return "warn";
    if (/\b(pass|passed|ok|succeeded|done|wrote|certified)\b/.test(l)) return "ok";
    return "";
  }
  function paint() {
    let lines = all;
    if (needle) lines = lines.filter((l) => l.toLowerCase().includes(needle));
    const shown = expanded || needle ? lines : lines.slice(-tail);
    pre.replaceChildren(...shown.map((l) =>
      el("span", { class: `log-line ${level(l)}` }, l + "\n")));
    meta.textContent = needle
      ? `${lines.length} of ${all.length} lines match`
      : (shown.length < all.length
          ? `last ${shown.length} of ${all.length} lines`
          : `${all.length} line${all.length === 1 ? "" : "s"}`);
  }
  /* Scrolling to the bottom only works once the node is in the document:
     paint() runs during construction, when scrollHeight is still 0 and the
     assignment is a silent no-op. Callers get an explicit method, and a
     follow viewer schedules one pass for after insertion. */
  function toBottom() { pre.scrollTop = pre.scrollHeight; }
  paint();
  if (follow) requestAnimationFrame(toBottom);

  const box = el("div", { class: "log-viewer" },
    el("div", { class: "log-bar" },
      el("span", { class: "log-title" }, title),
      meta,
      el("div", { class: "log-bar-tools" },
        search,
        all.length > tail ? toggle : null,
        onFollow || null,
        button("Copy", { variant: "ghost", size: "sm", icon: "copy",
          onClick: async () => {
            try { await navigator.clipboard.writeText(all.join("\n")); toast("Log copied"); }
            catch { toast("Clipboard blocked by the browser", false); }
          } }))),
    pre);
  /* append(text) lets a poller add lines without rebuilding the viewer, which
     is what used to throw the reader back to the top on every chunk. */
  box.appendLines = (chunk) => {
    const add = String(chunk || "").replace(/\s+$/, "").split("\n");
    if (add.length === 1 && add[0] === "") return;
    if (!add.length) return;
    const stuck = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 24;
    all.push(...add);
    paint();
    if (stuck || follow) toBottom();
  };
  box.scrollToBottom = toBottom;
  return box;
}

/* ------------------------------------------------------------- utilities --- */
/* A monospace identifier that can be copied with one click. */
function idCell(id, href) {
  const text = href ? el("a", { class: "id-link", href }, id) : el("span", { class: "id-text" }, id);
  return el("span", { class: "id-cell" }, text,
    iconButton("copy", `Copy ${id}`, {
      size: "sm", variant: "quiet",
      onClick: async (e) => {
        e.stopPropagation();
        try { await navigator.clipboard.writeText(id); toast(`Copied ${id}`); }
        catch { toast("Clipboard blocked by the browser", false); }
      },
    }));
}

/* epoch seconds / ISO -> a short relative time, with the exact value as a
   tooltip. Takes `now` so it never calls Date.now() implicitly at import. */
function timeAgo(value) {
  if (!value) return el("span", { class: "faint" }, "—");
  const ms = typeof value === "number" ? value * 1000 : Date.parse(String(value).replace(" ", "T"));
  if (!ms || isNaN(ms)) return el("span", {}, String(value));
  const d = Math.max(0, (Date.now() - ms) / 1000);
  const txt = d < 60 ? "just now"
    : d < 3600 ? `${Math.floor(d / 60)}m ago`
    : d < 86400 ? `${Math.floor(d / 3600)}h ago`
    : d < 2592000 ? `${Math.floor(d / 86400)}d ago`
    : new Date(ms).toISOString().slice(0, 10);
  return withTooltip(el("time", { datetime: new Date(ms).toISOString() }, txt),
    new Date(ms).toISOString().replace("T", " ").slice(0, 19) + " UTC");
}

function duration(startEpoch, endEpoch) {
  if (!startEpoch) return "—";
  const end = endEpoch || Date.now() / 1000;
  const s = Math.max(0, end - startEpoch);
  if (s < 1) return "<1s";
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${Math.round(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/* Parse --repo / --task out of a job's recorded argv. Never guesses: returns
   null when the flag is absent from the real command line. */
function parseCmd(cmd) {
  const s = String(cmd || "");
  const repo = /--repo\s+(\S+)/.exec(s);
  const task = /--task\s+(\S+)/.exec(s);
  const repoName = repo ? repo[1].split(/[\\/]/).pop().replace(/\.repo\.yaml$/, "") : null;
  return { repo: repoName, task: task ? task[1] : null };
}

/* The repository prefix of a task id ("click-clr-012" -> "click"). */
function repoOfId(id) {
  const m = /^([a-z0-9]+)-/.exec(String(id || ""));
  return m ? m[1] : "";
}
