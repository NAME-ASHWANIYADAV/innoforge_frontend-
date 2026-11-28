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
function fmtNum(v) {
  if (typeof v === "number" && !Number.isInteger(v)) return v.toFixed(v < 1 ? 3 : 2);
  return String(v);
}
const panel = (title, ...kids) => el("div", { class: "panel" }, el("h3", {}, title), ...kids);
const ghost = (text) => el("div", { class: "ghost", "aria-hidden": "true" }, text);
const skeleton = () => el("div", { class: "skel" }, el("span"), el("span"), el("span"));

let APP_VERSION = "";
function pageFoot() {
  return el("div", { class: "page-foot" },
    el("span", {}, `INNOFORGE console${APP_VERSION ? " v" + APP_VERSION : ""}`),
    el("span", {}, "powered by the GAUNTLET pipeline"),
    el("span", {}, "built for the Innodata AI Hackathon 2026"),
    el("a", { href: "#/about" }, "submission dossier"));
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

/* ---------- router ---------- */
const VIEWS = {};
async function route() {
  const hash = location.hash || "#/home";
  const [_, name, arg] = hash.split("/");
  document.querySelectorAll("[data-nav]").forEach((a) =>
    a.classList.toggle("active", a.dataset.nav === (name || "home")));
  const view = VIEWS[name] || VIEWS.home;
  const titles = { home: "Workspace", pipeline: "Pipeline", repos: "Repositories",
    runs: "Runs", ledger: "Ledger", claims: "Claims", method: "Method",
    config: "Settings", about: "Submission", task: arg || "Task" };
  document.title = `${titles[name] || "Workspace"} — INNOFORGE`;
  const root = document.getElementById("view");
  root.replaceChildren(skeleton());
  try {
    await view(root, arg);
    root.append(pageFoot());
  } catch (err) {
    root.replaceChildren(
      el("h1", {}, "Something broke"),
      el("div", { class: "err" }, String(err.message || err)));
  }
  root.focus({ preventScroll: true });
}
window.addEventListener("hashchange", route);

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
        el("a", { class: "rail-job", href: "#/runs" },
          el("span", { class: "dot run" }), `${j.kind} running`)));
  } catch { /* server restarting; stay quiet */ }
}
setInterval(railTick, 2000);

/* ---------- home ---------- */
VIEWS.home = async (root) => {
  const [ov, act] = await Promise.all([fetchJSON("/api/overview"), fetchJSON("/api/activity")]);
  APP_VERSION = ov.version;
  document.getElementById("railVer").textContent = `console v${ov.version}`;
  const s = ov.stats || {};
  const pct = (v) => (v === undefined ? undefined : `${Math.round(v * 100)}%`);
  const tiles = [
    [s.certificates_passing_gates, "certificates passing every gate"],
    [s.candidates_total, "candidates convicted or discarded"],
    [pct(s.cheaters_caught_rate), "shortcut probes caught"],
    [s.manual_interventions, "manual interventions (measured)"],
  ].filter(([v]) => v !== undefined);

  /* 60-day conviction strip */
  const days = [];
  const today = new Date();
  for (let i = 59; i >= 0; i--) {
    const d = new Date(today); d.setDate(today.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    days.push([key, act.days[key] || 0]);
  }
  const max = Math.max(1, ...days.map(([, c]) => c));
  const strip = el("div", { class: "strip" },
    days.map(([k, c]) => el("span", {
      class: `day ${c ? "" : "zero"}`, title: `${k}: ${c} convictions`,
      style: `height:${3 + Math.round((c / max) * 26)}px`,
    })));

  root.replaceChildren(
    ghost("01"),
    el("h1", { class: "hero-statement" },
      "Every task ", el("span", { class: "tone" }, "convicted"), ",",
      el("br"), el("span", { class: "tone2" }, "never trusted.")),
    el("p", { class: "sub" },
      "A certificate per task, every number produced by execution - and reproducible offline from its manifest."),
    strip,
    el("div", { class: "strip-cap" }, "Convictions per day, last 60 days - from the ledger."),
    el("div", { class: "tiles" },
      tiles.map(([v, label]) => el("div", { class: "tile", "data-ghost": fmtNum(v) },
        el("div", { class: "v" }, fmtNum(v)), el("div", { class: "k" }, label)))),
    el("div", { class: "grid c2" },
      panel("Certified tasks",
        ov.certified.length
          ? el("table", {},
              el("thead", {}, el("tr", {},
                el("th", {}, "Task"), el("th", {}, "Engine"),
                el("th", {}, "Difficulty band"), el("th", {}, "Regression tests"))),
              el("tbody", {}, ov.certified.map((t) =>
                el("tr", { class: "rowlink", onclick: () => (location.hash = `#/task/${t.id}`) },
                  el("td", {}, el("a", { href: `#/task/${t.id}` }, t.id)),
                  el("td", {}, t.engine),
                  el("td", {}, t.band ? chip(t.band, "run") : chip("not calibrated", "warn")),
                  el("td", {}, t.p2p)))))
          : el("div", { class: "empty" }, "No certified tasks yet. Forge one:",
              cmdRow("gauntlet forge --repo config/repos/<repo>.repo.yaml --task <id>"))),
      panel("Discard taxonomy",
        ov.funnel.length
          ? el("table", {}, el("tbody", {}, ov.funnel.map((f) =>
              el("tr", {}, el("td", {}, f.code), el("td", {}, f.count)))))
          : el("div", { class: "empty" }, "Ledger is empty. Mine a repo to populate it."))),
    el("h2", {}, "Repositories"),
    el("div", { class: "grid c3" },
      ov.repos.map((r) => panel(r.name,
        el("div", { class: "cmd" }, el("span", {}, r.path)),
        el("p", { class: "sub", style: "margin:10px 0 0" },
          el("a", { href: `#/repos/${r.name}` }, "Open repository"), " · ",
          el("a", { href: "#/runs" }, "mine or forge"))))),
    el("h2", {}, "Recent activity"),
    panel("",
      el("table", {},
        el("thead", {}, el("tr", {},
          el("th", {}, "Candidate"), el("th", {}, "Engine"), el("th", {}, "Outcome"),
          el("th", {}, "When"))),
        el("tbody", {}, ov.recent.map((r) =>
          el("tr", {},
            el("td", {}, r.candidate_id),
            el("td", {}, r.engine),
            el("td", {}, chip(r.reason_code || "?", r.accepted === "1" ? "ok" : "warn")),
            el("td", {}, fmtWhen(r.created_at))))))),
  );
};

/* ---------- pipeline ---------- */
function queueSection(title, rows, renderRow, emptyNode) {
  return [
    el("div", { class: "queue-head" },
      el("h2", { style: "margin:0" }, title),
      el("span", { class: "count" }, String(rows.length))),
    rows.length ? el("div", { class: "panel" }, el("table", {}, el("tbody", {}, rows.map(renderRow))))
                : emptyNode,
  ];
}

VIEWS.pipeline = async (root) => {
  const data = await fetchJSON("/api/pipeline");
  const q = data.queues;
  let engineFilter = "";
  const applyFilters = () => {
    const needle = search.value.toLowerCase();
    root.querySelectorAll("tbody tr").forEach((tr) => {
      const text = tr.textContent.toLowerCase();
      tr.style.display = text.includes(needle)
        && (!engineFilter || text.includes(engineFilter)) ? "" : "none";
    });
  };
  const search = el("input", {
    class: "search", type: "text", placeholder: "Filter by id, engine, or reason…  (press / to focus)",
    oninput: applyFilters,
  });
  const filters = el("div", { class: "filters" },
    [["", "All engines"], ["excision", "Excision"], ["pr_mirror", "PR-mirror"], ["cleanroom", "Cleanroom"]]
      .map(([val, label]) => el("button", {
        class: val === "" ? "on" : "",
        onclick: (e) => {
          engineFilter = val;
          filters.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.target));
          applyFilters();
        },
      }, label)));
  root.replaceChildren(...[
    ghost("02"),
    el("h1", {}, "Pipeline"),
    el("p", { class: "sub" }, "Candidates move left to right: sourced, convicted, certified. The ledger remembers everything."),
    search,
    filters,
    queueSection("Certified", q.certified, (t) =>
      el("tr", { class: "rowlink", onclick: () => (location.hash = `#/task/${t.id}`) },
        el("td", {}, el("a", { href: `#/task/${t.id}` }, t.id)),
        el("td", {}, t.engine),
        el("td", {}, t.band ? chip(t.band, "run") : chip("not calibrated", "warn")),
        el("td", {}, `${t.p2p} regression tests`),
        el("td", {}, chip(t.gates_clean ? "gates clean" : t.reasons.join(", "), toneOf(t.gates_clean)))),
      el("div", { class: "empty" }, "Nothing certified yet. Forge a candidate from the Runs page.")),
    queueSection("Verified candidates", q.candidates, (c) =>
      el("tr", {},
        el("td", {}, c.id), el("td", {}, c.engine),
        el("td", {}, chip("convicted, unforged", "ok")),
        el("td", {}, `${c.loc} lines excised · ${c.f2p} failing tests · ${c.p2p} guards`),
        el("td", {}, el("a", { href: "#/runs" }, "Forge it"))),
      el("div", { class: "empty" }, "No open candidates. Mine a repo:",
        cmdRow("gauntlet mine --repo config/repos/cachetools.repo.yaml --engines a,b --yield-mode"))),
    queueSection("Rejected", q.rejected, (c) =>
      el("tr", {},
        el("td", {}, c.id), el("td", {}, c.engine),
        el("td", {}, chip(c.reason || "rejected", "fail")),
        el("td", {}, fmtWhen(c.created_at))),
      el("div", { class: "empty" }, "Nothing rejected. The taxonomy will fill in as the gates fire.")),
  ].flat());
  window.onkeydown = (e) => {
    if (e.key === "/" && document.activeElement !== search) { e.preventDefault(); search.focus(); }
  };
};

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

/* ---------- task detail: Certificate | Evidence | Files | History -------- */
VIEWS.task = async (root, taskId) => {
  const d = await fetchJSON(`/api/task/${taskId}`);
  const cert = d.certificate;
  const certified = d.verdict === "CERTIFIED";

  const stamp = el("div", { class: `stamp ${certified ? "" : "rejected"}` },
    d.verdict, el("small", {}, certified ? "every number execution-produced" : d.reasons.join(", ")));

  const stepper = el("div", { class: "stepper" },
    d.stages.map((s) => el("div", { class: `step ${s.state}` },
      el("b", {}, s.label),
      el("span", {}, s.state === "done" ? "evidence recorded" : "not in this run"))));

  /* -- Certificate tab (the verdict surface) -- */
  function certificateTab() {
    // the verdict equation: each conjunct lights only if its gates all pass
    const groups = [
      ["oracle", ["oracle_runs"]],
      ["floor", ["noop_floor", "stub_bot", "p2p_floor"]],
      ["spec", ["spec_leakage", "spec_alignment"]],
      ["gym", ["gym_probes"]],
      ["mutation", ["mutation_kill"]],
      ["determinism", ["determinism"]],
      ["timing", ["timing_fairness"]],
      ["calibration", ["calibration_band"]],
    ];
    const byName = Object.fromEntries(d.gates.map((g) => [g.name, g]));
    const terms = [];
    for (const [label, names] of groups) {
      const present = names.filter((n) => byName[n]);
      if (!present.length) continue;
      const lit = present.every((n) => byName[n].passed);
      if (terms.length) terms.push(el("span", { class: "op" }, "∧"));
      terms.push(el("span", { class: `term ${lit ? "lit" : "dark"}` }, label));
    }
    const equation = el("div", { class: "equation" },
      el("span", { class: "eq-k" }, "verdict ="), ...terms);

    const gates = panel("Gate checklist",
      el("div", { class: "gates" }, d.gates.map((g) =>
        el("div", { class: "gate" },
          chip(g.passed ? "pass" : "fail", toneOf(g.passed)),
          el("span", { class: "g-name" }, g.name),
          el("span", { class: "g-val" }, fmtNum(g.value)),
          g.note ? el("span", { class: "g-note" }, g.note) : null,
          el("span", { class: "g-th" }, g.threshold)))));
    const cal = cert.calibration;
    const calPanel = panel("Calibration",
      cal ? [
        el("p", { class: "sub", style: "margin:0 0 8px" },
          "Difficulty band ", chip(cal.band || "-", "run"),
          " from live rollouts, graded in a pristine environment."),
        (() => {
          const m = /^(\d+)\s*-\s*(\d+)/.exec(cal.band || "");
          if (!m) return null;
          const lo = +m[1], hi = +m[2];
          return el("div", {},
            el("div", { class: "band-range" },
              el("span", { class: "tick", style: "left:0%" }, "0"),
              el("span", { class: "tick", style: "left:2%" }, "2"),
              el("span", { class: "tick", style: "left:70%" }, "70"),
              el("span", { class: "tick", style: "right:0" }, "100%"),
              el("div", { class: "window", style: "left:2%;width:68%" }),
              el("div", { class: "measured",
                style: `left:${lo}%;width:${Math.max(1.5, hi - lo)}%` })),
            el("p", { class: "band-cap" },
              `Measured ${lo}–${hi}% against the 2–70% buyer window (dashed).`));
        })(),
        el("table", {},
          el("thead", {}, el("tr", {}, el("th", {}, "Model"), el("th", {}, "Passes"), el("th", {}, "Rollouts"))),
          el("tbody", {}, Object.entries(cal.per_model).map(([m, r]) =>
            el("tr", {}, el("td", {}, m), el("td", {}, r.passes), el("td", {}, r.effective_n))))),
        cal.rollout_reviews.length
          ? el("div", { style: "margin-top:10px" },
              el("h3", {}, "Rollouts flagged for review"),
              el("table", {}, el("tbody", {}, cal.rollout_reviews.map((r) =>
                el("tr", {}, el("td", {}, r.run_id), el("td", {}, chip(r.verdict, "warn")),
                  el("td", {}, r.why))))))
          : el("p", { class: "sub", style: "margin:8px 0 0" }, "No false signals: every rollout graded cleanly."),
      ] : el("div", { class: "empty" }, "Not calibrated in this run. Run it from the Runs page, or:",
             cmdRow(`gauntlet calibrate --repo config/repos/<repo>.repo.yaml --task ${d.id}`)));
    const m = cert.mutation, det = cert.determinism, t = cert.timing;
    const tiles = el("div", { class: "grid c4" },
      m && el("div", { class: "tile" }, el("div", { class: "v" }, `${m.killed}/${m.nonequiv}`),
        el("div", { class: "k" }, `mutants killed (${m.denominator_method} denominator)`)),
      det && el("div", { class: "tile" }, el("div", { class: "v" }, `${det.runs - det.failures}/${det.runs}`),
        el("div", { class: "k" }, `shuffled reruns green (bound ≤ ${det.flake_bound_95})`)),
      t && el("div", { class: "tile" }, el("div", { class: "v" }, `${t.suite_wall_s}s`),
        el("div", { class: "k" }, `suite wall clock, p95 test ${t.slowest_test_p95_s}s`)),
      el("div", { class: "tile" }, el("div", { class: "v" }, cert.oracle.p2p_count),
        el("div", { class: "k" }, "regression tests guarding the feature")));
    const prov = panel("Provenance",
      el("table", {}, el("tbody", {},
        el("tr", {}, el("td", {}, "Repository commit"), el("td", {}, cert.provenance.repo_sha)),
        el("tr", {}, el("td", {}, "Container image"), el("td", {}, cert.provenance.image_digest || "local venv")),
        el("tr", {}, el("td", {}, "Feature merged"), el("td", {}, cert.provenance.feature_last_commit_date || "-")),
        el("tr", {}, el("td", {}, "Canary string embedded"), el("td", {}, chip(cert.provenance.canary_guid_present ? "yes" : "no", toneOf(cert.provenance.canary_guid_present)))),
        el("tr", {}, el("td", {}, "Manual interventions"), el("td", {}, cert.provenance.manual_interventions)))));
    const actions = panel("Actions",
      el("div", { style: "display:flex;gap:10px;flex-wrap:wrap" },
        el("button", { class: "primary", onclick: () => launchAndGo("regauntlet", { task: d.id }) },
          "Verify manifest"),
        cert.calibration && el("button", { onclick: () => launchAndGo("calibrate", { repo: repoOf(d.id), task: d.id, replay: true }) },
          "Replay calibration offline")),
      el("div", { style: "margin-top:10px;display:flex;flex-direction:column;gap:6px" },
        cmdRow(d.replay_cmd || `gauntlet regauntlet --task ${d.id}`)));
    return [equation, el("div", { class: "grid c2" }, gates, calPanel), tiles,
            el("div", { style: "height:14px" }),
            el("div", { class: "grid c2" }, prov, actions)];
  }

  /* -- Evidence tab (raw artifacts behind each number) -- */
  let evidenceCache = null;
  async function evidenceTab(host) {
    host.replaceChildren(el("p", { class: "sub" }, "Loading evidence…"));
    evidenceCache ??= await fetchJSON(`/api/task/${d.id}/evidence`);
    const ev = evidenceCache;

    const probePanels = (ev.probes && ev.probes.length ? ev.probes : null)?.map((p) => panel(p.name,
      el("div", { style: "margin-bottom:8px" },
        chip(p.caught ? "caught" : "missed", toneOf(p.caught)), " ",
        el("span", { class: "g-note" }, `neutralized by ${p.gate}`)),
      kvTable(p.details)));

    const survivors = new Set((ev.mutation?.survivors || []).map((s) => s.split(":")[0]));
    const mutPanel = panel("Mutation audit (diff-scoped, executable denominator)",
      ev.mutation ? [
        el("table", {},
          el("thead", {}, el("tr", {}, el("th", {}, "Mutant"), el("th", {}, "Function"),
            el("th", {}, "Operator"), el("th", {}, "Outcome"))),
          el("tbody", {}, (ev.mutation.per_mutant || []).map((m) =>
            el("tr", {},
              el("td", {}, m.id), el("td", {}, m.fn), el("td", {}, m.op),
              el("td", {}, survivors.has(m.id)
                ? chip("survived - audited near-equivalent", "warn")
                : chip(m.status || "killed", m.status === "nonviable" ? "warn" : "ok")))))),
        el("p", { class: "sub", style: "margin:8px 0 0" },
          "Survivors are excluded from the kill denominator and disclosed, never hidden."),
      ] : el("div", { class: "empty" }, "No mutation audit recorded for this task."));

    const detPanel = panel(`Determinism matrix (${ev.determinism.length} shuffled reruns)`,
      ev.determinism.length ? [
        el("div", { class: "det-grid" }, ev.determinism.map((r) =>
          el("span", { class: `det-cell ${r.clean ? "" : "bad"}`,
            "data-tip": `${r.run}: ${r.passed}/${r.collected} passed` }))),
        el("p", { class: "sub", style: "margin:10px 0 0" },
          "Each cell is a full suite run with randomized order and PYTHONHASHSEED."),
      ] : el("div", { class: "empty" }, "No determinism junit files for this task."));

    const trPane = el("div", { class: "transcript" });
    async function openTranscript(fname) {
      trPane.replaceChildren(el("p", { class: "sub" }, "Loading transcript…"));
      try {
        const t = await fetchJSON(`/api/task/${d.id}/rollout?name=${encodeURIComponent(fname)}`);
        trPane.replaceChildren(panel(`Transcript - ${t.model} (t=${t.temperature}, sample ${t.sample_idx})`,
          el("div", { class: "t-head" },
            chip(t.status, t.status === "graded" ? "ok" : "warn"),
            chip(`${t.f2p_passed}/${t.f2p_total} hidden+visible F2P`, t.f2p_passed > 0 ? "warn" : ""),
            chip(t.p2p_clean ? "regressions clean" : "regressions broken", toneOf(t.p2p_clean)),
            t.completion_cached && chip("served from cache", "run"),
            (t.tamper_stripped || []).length ? chip(`${t.tamper_stripped.length} test hunks stripped`, "fail") : null),
          el("p", { class: "sub", style: "margin:4px 0 8px" },
            `prompt sha ${String(t.prompt_sha256).slice(0, 16)}… · completion sha ${String(t.completion_sha256).slice(0, 16)}…`),
          el("div", { class: "viewer", style: "border-top:1px solid var(--line)" },
            el("pre", {}, t.completion_text || "(empty completion)"))));
      } catch (err) { trPane.replaceChildren(el("div", { class: "err" }, String(err.message))); }
    }
    const rollPanel = panel("Rollout trajectories (click one for the full transcript)",
      ev.rollouts.length ? el("table", {},
        el("thead", {}, el("tr", {}, el("th", {}, "Model"), el("th", {}, "t"), el("th", {}, "#"),
          el("th", {}, "Status"), el("th", {}, "F2P"), el("th", {}, "Cached"))),
        el("tbody", {}, ev.rollouts.map((r) =>
          el("tr", { class: "rowlink", onclick: () => openTranscript(r.file) },
            el("td", {}, r.model), el("td", {}, r.temperature), el("td", {}, r.sample_idx),
            el("td", {}, chip(r.status, r.status === "graded" ? "ok" : "warn")),
            el("td", {}, `${r.f2p_passed}/${r.f2p_total}`),
            el("td", {}, r.cached ? "yes" : "live")))))
        : el("div", { class: "empty" }, "No rollout trajectories on disk for this task."));

    host.replaceChildren(
      probePanels
        ? el("div", { class: "grid c2" }, probePanels)
        : panel("Shortcut probes",
            el("div", { class: "empty" },
              "No probe run recorded for this task. Run the grading-integrity gym:",
              cmdRow(`gauntlet gym --repo config/repos/<repo>.repo.yaml --task ${d.id}`))),
      mutPanel, detPanel, rollPanel, trPane,
      ev.req_map ? panel("Requirement ↔ test map (from the spec run)", kvTable(ev.req_map)) : null,
    );
  }

  /* -- Files tab -- */
  function filesTab(host) {
    const viewer = el("div", { class: "viewer" });
    const meta = el("div", { class: "file-meta" });
    const tabs = el("div", { class: "tabs" });
    async function openFile(name, btn) {
      tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      viewer.replaceChildren(el("p", { class: "sub" }, "Loading…"));
      try {
        const f = await fetchJSON(`/api/task/${d.id}/file?name=${encodeURIComponent(name)}`);
        const lines = f.content.split("\n").length;
        meta.replaceChildren(
          el("span", {}, name),
          el("span", {}, `${lines} lines · ${new Blob([f.content]).size.toLocaleString()} bytes`),
          chip("read-only artifact", "run"));
        if (f.kind === "markdown") viewer.replaceChildren(el("div", { class: "md", html: renderMarkdown(f.content) }));
        else if (f.kind === "diff") viewer.replaceChildren(renderDiff(f.content));
        else if (f.kind === "json") viewer.replaceChildren(el("pre", {}, JSON.stringify(JSON.parse(f.content), null, 1)));
        else viewer.replaceChildren(numberedPre(f.content));
      } catch (err) { viewer.replaceChildren(el("div", { class: "err" }, String(err.message))); }
    }
    d.files.forEach((name, i) => {
      const btn = el("button", { onclick: () => openFile(name, btn) }, name.split("/").pop());
      tabs.append(btn);
      if (i === 0) queueMicrotask(() => openFile(name, btn));
    });
    host.replaceChildren(
      el("p", { class: "sub" },
        "The agent-visible package beside the grader-side split. Hidden tests never enter the agent image."),
      tabs, viewer, meta);
  }

  /* -- History tab -- */
  let historyCache = null;
  async function historyTab(host) {
    host.replaceChildren(el("p", { class: "sub" }, "Loading history…"));
    historyCache ??= await fetchJSON(`/api/task/${d.id}/evidence`);
    const rows = historyCache.history || [];
    host.replaceChildren(panel("Ledger history (every conviction attempt for this id)",
      rows.length ? el("table", {},
        el("thead", {}, el("tr", {}, el("th", {}, "When"), el("th", {}, "Engine"),
          el("th", {}, "Stage died"), el("th", {}, "Outcome"), el("th", {}, "Cost"))),
        el("tbody", {}, rows.map((r) => el("tr", {},
          el("td", {}, fmtWhen(r.created_at)), el("td", {}, r.engine),
          el("td", {}, r.stage_died || "-"),
          el("td", {}, chip(r.reason_code, r.accepted === "1" ? "ok" : "fail")),
          el("td", {}, r.cost_usd ? `$${r.cost_usd}` : "-")))))
        : el("div", { class: "empty" }, "No ledger rows for this id yet.")));
  }

  /* -- tab bar -- */
  const body = el("div", {});
  const tabDefs = [
    ["Certificate", (h) => h.replaceChildren(...certificateTab())],
    ["Evidence", evidenceTab],
    ["Files", filesTab],
    ["History", historyTab],
  ];
  const tabBar = el("div", { class: "view-tabs" });
  tabDefs.forEach(([label, render], i) => {
    const b = el("button", {
      onclick: async () => {
        tabBar.querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
        await render(body);
      },
    }, label);
    tabBar.append(b);
    if (i === 0) { b.classList.add("active"); queueMicrotask(() => render(body)); }
  });

  root.replaceChildren(
    ghost("02a"),
    el("div", { class: "crumb" }, el("a", { href: "#/pipeline" }, "Pipeline"), " / ", d.id),
    stamp,
    el("h1", {}, d.id),
    el("p", { class: "sub" }, `${cert.engine} engine — certificate issued ${fmtWhen(cert.created_at)}`),
    stepper, tabBar, body,
  );
};

function repoOf(taskId) { return taskId.split("-")[0]; }

async function launchAndGo(kind, params) {
  try {
    await fetchJSON("/api/jobs", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, params }),
    });
    location.hash = "#/runs";
  } catch (err) { toast(err.message, false); }
}

/* ---------- runs ---------- */
let logTimer = null;
VIEWS.runs = async (root) => {
  if (logTimer) { clearInterval(logTimer); logTimer = null; }
  const [ov, budgets] = await Promise.all([fetchJSON("/api/overview"), fetchJSON("/api/budgets")]);
  const taskIds = ov.certified.map((c) => c.id);

  const kind = el("select", {},
    ["forge", "calibrate", "mine", "gym", "intake", "regauntlet", "verify"].map((k) => el("option", { value: k }, k)));
  const repo = el("select", {}, ov.repos.map((r) => el("option", { value: r.name }, r.name)));
  const task = el("input", { type: "text", list: "taskIds", placeholder: "cachetools-exc-003" });
  const dl = el("datalist", { id: "taskIds" }, taskIds.map((t) => el("option", { value: t })));
  const specMode = el("select", {}, ["template", "llm"].map((v) => el("option", { value: v }, `${v} spec`)));
  const calibrate = el("input", { type: "checkbox" });
  const replay = el("input", { type: "checkbox" });
  const busyNote = el("p", { class: "sub", style: "margin:8px 0 0" });

  const launchBtn = el("button", {
    class: "primary",
    onclick: async () => {
      const params = { repo: repo.value, task: task.value.trim(),
        spec_mode: specMode.value, calibrate: calibrate.checked, replay: replay.checked };
      try {
        await fetchJSON("/api/jobs", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: kind.value, params }),
        });
        await refresh();
      } catch (err) { busyNote.textContent = err.message; }
    },
  }, "Launch");

  /* budgets: configured ceilings beside measured spend */
  const ceil = budgets.ceilings || {};
  const meas = budgets.measured || {};
  const spendFrac = ceil.max_usd_per_bulk_run
    ? Math.min(1, meas.llm_usd_certified / ceil.max_usd_per_bulk_run) : 0;
  const budgetPanel = panel("Budgets (ceilings from config, spend from certificates)",
    el("div", { class: "meter-row" },
      el("div", { class: "lab" },
        el("span", {}, "LLM spend across certified tasks"),
        el("span", {}, `$${fmtNum(meas.llm_usd_certified ?? 0)} of $${fmtNum(ceil.max_usd_per_bulk_run ?? 0)} per bulk run`)),
      el("div", { class: `meter ${spendFrac > 0.7 ? "hot" : ""}` },
        el("span", { style: `width:${Math.round(spendFrac * 100)}%` }))),
    el("div", { class: "meter-row" },
      el("div", { class: "lab" },
        el("span", {}, "Call ceiling per run"),
        el("span", {}, `${ceil.max_calls_per_run ?? "-"} calls max · ${meas.completions_cached ?? 0} completions cached for offline replay`)),
      el("div", { class: "meter" }, el("span", { style: "width:0%" }))),
    el("p", { class: "sub", style: "margin:6px 0 0" },
      `Active models: ${(budgets.target_models || []).map((m) => m.id).join("  ·  ") || "none configured"}`));

  const history = el("div", {});
  const logPane = el("div", { class: "log" }, "Select a job to follow its log.");
  let followed = null, offset = 0;

  async function follow(jobId) {
    followed = jobId; offset = 0;
    logPane.textContent = "";
    if (logTimer) clearInterval(logTimer);
    const tick = async () => {
      try {
        const j = await fetchJSON(`/api/jobs/${followed}?offset=${offset}`);
        if (j.log) {
          logPane.append(j.log);
          offset = j.log_end;
          logPane.scrollTop = logPane.scrollHeight;
        }
        if (j.status !== "running" && j.status !== "queued") {
          clearInterval(logTimer); logTimer = null;
          await refresh();
        }
      } catch { clearInterval(logTimer); logTimer = null; }
    };
    logTimer = setInterval(tick, 1000);
    await tick();
  }

  async function refresh() {
    const data = await fetchJSON("/api/jobs");
    const writerBusy = data.writer_busy;
    launchBtn.disabled = writerBusy && ["forge", "calibrate", "mine", "gym", "intake"].includes(kind.value);
    busyNote.textContent = writerBusy
      ? "A mutating run is in progress - one writer at a time keeps artifacts honest."
      : "";
    history.replaceChildren(
      data.jobs.length
        ? el("table", {},
            el("thead", {}, el("tr", {},
              el("th", {}, "Job"), el("th", {}, "Status"), el("th", {}, "Exit"), el("th", {}, ""))),
            el("tbody", {}, data.jobs.map((j) => el("tr", {},
              el("td", {}, el("a", { href: "#", onclick: (e) => { e.preventDefault(); follow(j.id); } },
                `${j.kind} — ${j.id}`)),
              el("td", {}, chip(j.status,
                j.status === "succeeded" ? "ok" : j.status === "failed" ? "fail"
                  : j.status === "cancelled" || j.status === "interrupted" ? "warn" : "run")),
              el("td", {}, j.returncode ?? ""),
              el("td", {}, (j.status === "running" || j.status === "queued")
                ? el("button", { class: "danger", onclick: async () => {
                    await fetchJSON(`/api/jobs/${j.id}/cancel`, { method: "POST" });
                    await refresh();
                  } }, "Cancel") : "")))))
        : el("div", { class: "empty" },
            "No runs recorded. Launch one above, or from a terminal:",
            cmdRow("gauntlet forge --repo config/repos/cachetools.repo.yaml --task cachetools-exc-003 --spec-mode llm --calibrate")),
    );
    const running = data.jobs.find((j) => j.status === "running");
    if (running && !logTimer) follow(running.id);
  }

  kind.addEventListener("change", () => refresh());

  root.replaceChildren(
    ghost("04"),
    el("h1", {}, "Runs"),
    el("p", { class: "sub" }, "Every launch here is the same CLI a terminal runs - the console adds eyes, not a second code path."),
    panel("Launch a run",
      el("div", { style: "display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end" },
        el("label", { class: "field" }, "Command", kind),
        el("label", { class: "field" }, "Repository", repo),
        el("label", { class: "field" }, "Task id", task, dl),
        el("label", { class: "field" }, "Spec", specMode),
        el("label", { class: "switch" }, calibrate, "calibrate"),
        el("label", { class: "switch" }, replay, "replay (offline)"),
        launchBtn),
      busyNote),
    budgetPanel,
    el("h2", {}, "Live log"),
    logPane,
    el("h2", {}, "History"),
    history,
  );
  await refresh();
};

/* ---------- claims ---------- */
VIEWS.claims = async (root) => {
  const data = await fetchJSON("/api/claims");
  root.replaceChildren(
    ghost("06"),
    el("h1", {}, "Claims"),
    el("p", { class: "sub" },
      "The only numbers a slide may quote. Regenerated from artifacts, audited by re-execution - never typed by hand."),
    panel("",
      el("table", {},
        el("thead", {}, el("tr", {}, el("th", {}, "Claim"), el("th", {}, "Value"))),
        el("tbody", {}, data.rows.map((r) =>
          el("tr", {}, el("td", {}, r.name), el("td", {}, fmtNum(r.value))))))),
    panel("Re-audit",
      el("p", { class: "sub", style: "margin:0 0 10px" },
        "Recomputes every claim from the ledger and certificates and compares."),
      el("div", { style: "display:flex;gap:10px;align-items:center;flex-wrap:wrap" },
        busyButton("Run the audit", "primary", () => launchAndGo("verify", {})),
        cmdRow(data.verify_cmd))),
  );
  root.querySelectorAll("table").forEach((t) => t.tHead && makeSortable(t));
};

/* ---------- settings (the control surface, read from config files) ------- */
VIEWS.config = async (root) => {
  const cfg = await fetchJSON("/api/config");
  function section(title, entry) {
    const flat = [];
    (function walk(obj, prefix) {
      for (const [k, v] of Object.entries(obj || {})) {
        if (typeof v === "object" && v !== null && !Array.isArray(v)) walk(v, `${prefix}${k}.`);
        else flat.push([prefix + k, Array.isArray(v) ? JSON.stringify(v) : String(v)]);
      }
    })(entry.data, "");
    return panel(title,
      el("div", { class: "cmd", style: "margin-bottom:10px" }, el("span", {}, entry.path), copyBtn(entry.path)),
      el("table", { class: "kv" }, el("tbody", {},
        flat.map(([k, v]) => el("tr", {}, el("td", {}, k), el("td", {}, v))))));
  }
  root.replaceChildren(
    ghost("08"),
    el("h1", {}, "Settings"),
    el("p", { class: "sub" },
      "The factory is configured in three files, never in code. Edit the file, rerun - the console reads them live."),
    section("Gate thresholds", cfg.thresholds),
    section("Models and budget", cfg.models),
    section("Tier-2 feature flags", cfg.features),
  );
};

/* ---------- repositories ---------- */
VIEWS.repos = async (root, arg) => {
  if (!arg) {
    const ov = await fetchJSON("/api/overview");
    root.replaceChildren(
      ghost("03"),
      el("h1", {}, "Repositories"),
      el("p", { class: "sub" },
        "Each repository is profiled before anything is mined from it: suite size, flake census, pinned commit, hermetic image. One config file per repo."),
      el("div", { class: "grid c2" },
        ov.repos.map((r) => panel(r.name,
          el("div", { class: "cmd" }, el("span", {}, r.path)),
          el("p", { class: "sub", style: "margin:12px 0 0" },
            el("a", { href: `#/repos/${r.name}` }, "Open the dossier"))))));
    return;
  }
  const r = await fetchJSON(`/api/repo/${arg}`);
  const prof = r.profiles[r.profiles.length - 1];
  const funnelTiles = [];
  for (const m of r.mines) {
    const ex = m.excision || {};
    funnelTiles.push(
      el("div", { class: "tile", "data-ghost": String(ex.clusters_total ?? "") },
        el("div", { class: "v" }, ex.clusters_total ?? "-"),
        el("div", { class: "k" }, "coverage clusters found")),
      el("div", { class: "tile", "data-ghost": String(ex.candidates_verified ?? "") },
        el("div", { class: "v" }, ex.candidates_verified ?? "-"),
        el("div", { class: "k" }, "excision candidates verified")),
      el("div", { class: "tile" },
        el("div", { class: "v" }, (m.pr_mirror || {}).candidates_verified
          ?? (m.pr_mirror || {}).verified ?? 0),
        el("div", { class: "k" }, "PR-mirror candidates verified")),
      el("div", { class: "tile" },
        el("div", { class: "v" }, r.certified.length),
        el("div", { class: "k" }, "certified task packages")));
    break; // latest mine run only
  }
  root.replaceChildren(
    ghost("03"),
    el("div", { class: "crumb" }, el("a", { href: "#/repos" }, "Repositories"), " / ", r.name),
    el("h1", {}, r.name),
    el("p", { class: "sub" }, "The conviction record for this repository."),
    prof ? el("div", { class: "grid c2" },
      panel("Intake profile",
        el("table", {}, el("tbody", {},
          el("tr", {}, el("td", {}, "Pinned commit"), el("td", {}, prof.commit_sha)),
          el("tr", {}, el("td", {}, "Container image"), el("td", {}, prof.image_digest || "local venv")),
          el("tr", {}, el("td", {}, "Python"), el("td", {}, prof.python_version)),
          el("tr", {}, el("td", {}, "Tests collected"), el("td", {}, prof.test_count)),
          el("tr", {}, el("td", {}, "Flakes quarantined"),
            el("td", {}, (prof.quarantined_flakes || []).length
              ? prof.quarantined_flakes.join(", ") : "none (3 shuffled runs)")),
          el("tr", {}, el("td", {}, "Profiled"), el("td", {}, fmtWhen(prof.created_at)))))),
      panel("Certified from this repository",
        r.certified.length
          ? el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" },
              r.certified.map((t) => el("a", { href: `#/task/${t}`, class: "chip ok" }, t)))
          : el("div", { class: "empty" }, "Nothing certified yet from this repository.")))
      : el("div", { class: "empty" }, "No intake profile yet. Run it:",
          cmdRow(`gauntlet intake --repo ${r.config_path}`)),
    funnelTiles.length ? el("div", { class: "tiles" }, funnelTiles) : null,
    el("h2", {}, "Open candidates"),
    panel("",
      r.mines.length && r.mines[0].candidates.length
        ? el("table", {},
            el("thead", {}, el("tr", {}, el("th", {}, "Candidate"), el("th", {}, "Engine"),
              el("th", {}, "Lines"), el("th", {}, "Failing tests"), el("th", {}, "Guards"))),
            el("tbody", {}, r.mines[0].candidates.map((c) =>
              el("tr", {}, el("td", {}, c.id), el("td", {}, c.engine),
                el("td", {}, c.loc), el("td", {}, c.f2p), el("td", {}, c.p2p)))))
        : el("div", { class: "empty" }, "No mined candidates on disk. Mine the repo:",
            cmdRow(`gauntlet mine --repo ${r.config_path} --engines a,b --yield-mode`))),
  );
  root.querySelectorAll("table").forEach((t) => t.tHead && makeSortable(t));
};

/* ---------- ledger ---------- */
VIEWS.ledger = async (root) => {
  const led = await fetchJSON("/api/ledger");
  const max = Math.max(1, ...led.taxonomy.map((t) => t.count));
  root.replaceChildren(
    ghost("05"),
    el("h1", {}, "Ledger"),
    el("p", { class: "sub" },
      "Every candidate ever sourced, and what the gates decided. Nothing is deleted; rejection is data."),
    el("div", { class: "tiles" },
      el("div", { class: "tile", "data-ghost": String(led.total) },
        el("div", { class: "v" }, led.total), el("div", { class: "k" }, "convictions recorded")),
      el("div", { class: "tile", "data-ghost": String(led.accepted) },
        el("div", { class: "v" }, led.accepted), el("div", { class: "k" }, "accepted")),
      el("div", { class: "tile" },
        el("div", { class: "v" }, led.total - led.accepted),
        el("div", { class: "k" }, "rejected, taxonomy-coded")),
      el("div", { class: "tile" },
        el("div", { class: "v" }, `${Math.round(100 * led.accepted / Math.max(1, led.total))}%`),
        el("div", { class: "k" }, "acceptance rate"))),
    panel("Discard taxonomy (distribution)",
      el("div", {}, led.taxonomy.map((t) =>
        el("div", { class: `tax-row ${t.code === "ACCEPTED" ? "" : "neg"}` },
          el("span", { class: "code" }, t.code),
          el("div", { class: "bar" },
            el("span", { style: `width:${Math.round(100 * t.count / max)}%` })),
          el("span", { class: "n" }, t.count))))),
    el("h2", {}, "All rows"),
    panel("",
      makeSortable(el("table", {},
        el("thead", {}, el("tr", {},
          el("th", {}, "Candidate"), el("th", {}, "Repository"), el("th", {}, "Engine"),
          el("th", {}, "Outcome"), el("th", {}, "Cost $"), el("th", {}, "When"))),
        el("tbody", {}, led.rows.map((r) =>
          el("tr", {},
            el("td", {}, r.candidate_id), el("td", {}, r.repo), el("td", {}, r.engine),
            el("td", {}, chip(r.reason_code || "?", r.accepted === "1" ? "ok" : "fail")),
            el("td", {}, r.cost_usd || "0"), el("td", {}, fmtWhen(r.created_at)))))))),
  );
};

/* ---------- method ---------- */
const STAGE_DOCTRINE = [
  ["S0", "Intake", "Profile the repository before trusting it: three shuffled suite runs quarantine flakes, coverage maps every test to the functions it touches, and the hermetic image digest is pinned.",
    ["collected-count manifest", "flake census"], "gauntlet intake --repo <cfg>"],
  ["S1", "Sourcing", "Three engines produce candidates: excision removes a merged feature and keeps the reversed diff as gold; PR-mirror splits real feature commits into gold and test patches; cleanroom (flagged) runs three isolated LLM roles for starter repos.",
    ["execution-derived F2P", "anti-chaining clusters"], "gauntlet mine --repo <cfg> --engines a,b"],
  ["S2", "Floor", "A task must fail honestly before it can pass honestly: the base tree runs red, gold runs green, a no-op scores exactly zero, and a stub bot must fail every requirement group. Thin regression suites are refused.",
    ["noop == 0.0", "p2p floor"], "part of every forge"],
  ["S3", "Spec", "The instruction is written from behavior, never from the gold patch - the gold body enters no prompt. Leakage is measured at zero tolerance and every requirement maps to visible and hidden tests.",
    ["leakage n-gram == 0", "dual alignment"], "gauntlet forge --spec-mode llm"],
  ["S4", "Gym + Mutation", "Four executable shortcut probes each plant a known cheat the harness must neutralize, with a gold positive control. Diff-scoped AST mutants measure whether the tests actually discriminate - survivors are audited and disclosed, never hidden.",
    ["4/4 probes caught", "kill rate, executable denominator"], "gauntlet gym --repo <cfg> --task <id>"],
  ["S5", "Calibration", "Live model rollouts are graded in a pristine environment that ignores a submission's own output. Every rollout is classified by a false-signal taxonomy; infra failures never count toward pass@k. Difficulty becomes a measured Wilson band, not an adjective.",
    ["false-signal taxonomy", "band from effective n"], "gauntlet calibrate --repo <cfg> --task <id>"],
  ["S6", "Package", "The task ships as an agent-visible package beside a grader-side hidden split, sealed by a SHA-256 manifest inside the certificate. One command replays the whole verdict offline.",
    ["manifest verify", "offline replay"], "gauntlet regauntlet --task <id>"],
];

VIEWS.method = async (root) => {
  const cfg = await fetchJSON("/api/config");
  const th = cfg.thresholds.data;
  const hard = [
    ["minimum regression tests", th.s2_chairs?.min_p2p_tests],
    ["mutation kill floor", th.s4_gym?.mutation_min_kill],
    ["determinism runs (bulk)", th.determinism?.bulk_runs],
    ["max suite wall clock", `${th.timing?.max_suite_wall_s}s`],
    ["spec leakage tolerance", 0],
    ["hidden split fraction", th.s4_gym?.hidden_split_fraction],
  ];
  root.replaceChildren(
    ghost("07"),
    el("h1", {}, "Method"),
    el("p", { class: "sub" },
      "Seven stages, cost-ascending: free deterministic gates run first, paid model calls run last. A task is not generated and trusted - it is convicted on evidence."),
    panel("The gauntlet, stage by stage",
      el("div", {}, STAGE_DOCTRINE.map(([sn, title, body, gates, cli]) =>
        el("div", { class: "stage-card" },
          el("div", { class: "sn" }, sn),
          el("div", {},
            el("h4", {}, title),
            el("p", {}, body),
            el("div", { class: "gates-line" },
              gates.map((g) => chip(g, "run")),
              el("span", { class: "g-note", style: "margin-left:6px" }, cli))))))),
    el("div", { class: "grid c2" },
      panel("Hard thresholds in force (from config, live)",
        el("table", {}, el("tbody", {}, hard.map(([k, v]) =>
          el("tr", {}, el("td", {}, k), el("td", {}, String(v))))))),
      panel("Why it holds up",
        el("p", { class: "sub", style: "margin:0 0 8px" },
          "Every accept/reject is a deterministic gate over typed certificate blocks. The claims file is regenerated from artifacts and audited by re-execution. The planted-defect suite proves the gates catch cheats - leaky specs, forged output, silent deselection - not just pass friendly input."),
        cmdRow("python verify_claims.py"))),
  );
};

/* ---------- submission dossier (about) ---------- */
VIEWS.about = async (root, arg) => {
  const which = arg || "submission";
  const d = await fetchJSON(`/api/doc?name=${encodeURIComponent(which)}`);
  const tabs = el("div", { class: "view-tabs" },
    [["submission", "Submission note"], ["readme", "README"], ["architecture", "Architecture"]]
      .map(([k, label]) => el("button", {
        class: k === which ? "active" : "",
        onclick: () => { location.hash = `#/about/${k}`; },
      }, label)));
  root.replaceChildren(
    ghost("09"),
    el("h1", {}, "Submission"),
    el("p", { class: "sub" },
      "The dossier as the judges receive it - served from the repository files, not retyped."),
    tabs,
    el("div", { class: "panel" },
      el("div", { class: "cmd", style: "margin-bottom:12px" }, el("span", {}, d.path), copyBtn(d.path)),
      el("div", { class: "md", html: renderMarkdown(d.content) })),
  );
};

/* ---------- boot ---------- */
route();
railTick();
