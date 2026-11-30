/* INNOFORGE console - Pipeline page.
   Uses the shell (app.js) and the component system (components.js).
   Data contract: docs/CONSOLE_DATA.md - render only fields listed there.

   The page is ONE candidate table over the three queues of /api/pipeline.
   Stacking the queues vertically hid the fact that they are three states of
   the same object; a single table with a state filter lets an operator sort
   and search across all of them, and the detail opens in a drawer so the
   table keeps its filters, its page and its scroll position. */
"use strict";

/* The mine command the empty candidate queue offers to copy. /api/pipeline
   carries no repository list, so the path stays a placeholder rather than
   naming a repository this page never read. (The Repositories page prints the
   same command with the real config_path once a repo is configured.) */
const PIPE_MINE_CMD =
  "gauntlet mine --repo config/repos/<repo>.repo.yaml --engines a,b --yield-mode";

/* ---------------------------------------------------------------- helpers --- */

/* The ledger's `repo` column is written as it was passed on the command line,
   which may be a path to the repo yaml. The table wants the bare name. */
function pipeRepoLabel(value) {
  const raw = String(value || "");
  if (!raw) return "";
  return raw.split(/[\\/]/).pop().replace(/\.repo\.yaml$/, "");
}

/* One row shape for all three queues so a single table can hold them. Only
   fields the API actually returns are copied; `kind` records which queue the
   row came from, which is what the status column reads.
   Note: mine-run candidates carry no timestamp in the contract, so their
   Updated cell is honestly empty rather than filled with a guess. */
function pipeRowsFrom(queues) {
  const certified = (queues.certified || []).map((t) => ({
    kind: "certified",
    id: t.id,
    engine: t.engine || "",
    repo: pipeRepoLabel(repoOfId(t.id)),
    band: t.band === undefined ? null : t.band,
    p2p: t.p2p === undefined ? null : t.p2p,
    gates_clean: !!t.gates_clean,
    reasons: t.reasons || [],
    created_at: t.created_at || "",
  }));
  const verified = (queues.candidates || []).map((c) => ({
    kind: "verified",
    id: c.id,
    engine: c.engine || "",
    repo: pipeRepoLabel(repoOfId(c.id)),
    loc: c.loc === undefined ? null : c.loc,
    f2p: c.f2p === undefined ? null : c.f2p,
    p2p: c.p2p === undefined ? null : c.p2p,
    created_at: "",
  }));
  const rejected = (queues.rejected || []).map((r) => ({
    kind: "rejected",
    id: r.id,
    engine: r.engine || "",
    repo: pipeRepoLabel(r.repo || repoOfId(r.id)),
    reason: r.reason || "",
    created_at: r.created_at || "",
  }));
  return [...certified, ...verified, ...rejected];
}

/* Everything the search box is allowed to match: id, engine, repo, reason. */
function pipeHaystack(row) {
  return [row.id, row.engine, row.repo, row.reason, (row.reasons || []).join(" ")]
    .filter(Boolean).join(" ").toLowerCase();
}

function pipeMono(text) {
  return el("span", { class: "pipe-mono" }, String(text));
}

/* Epoch for sorting. dataTable sorts numerically when every value parses as a
   number, and an ISO string parses as its year - so hand it real millis. */
function pipeStamp(row) {
  if (!row.created_at) return 0;
  const ms = Date.parse(String(row.created_at).replace(" ", "T"));
  return isNaN(ms) ? 0 : ms;
}

/* The status vocabulary, with the real reason code as the text.
   A certified row whose gates are not clean is NOT painted green: the
   certificate exists but the thresholds flagged it, and saying "certified"
   there would overstate what the artifact shows. */
function pipeStatus(row) {
  if (row.kind === "certified") {
    if (row.gates_clean) return statusBadge("certified");
    const codes = row.reasons;
    return statusBadge("warning", codes[0] || "gates not clean",
      { mono: codes.length > 0, title: codes.join(", ") || undefined });
  }
  if (row.kind === "verified") return statusBadge("verified", "Convicted, unforged");
  return statusBadge("rejected", row.reason || "Rejected", { mono: !!row.reason });
}

/* A sortable, searchable string for the status column. */
function pipeStatusText(row) {
  if (row.kind === "certified") return row.gates_clean ? "certified" : (row.reasons[0] || "gates");
  if (row.kind === "verified") return "convicted";
  return row.reason || "rejected";
}

function pipeKindLabel(kind) {
  if (kind === "certified") return "Certified candidate";
  if (kind === "verified") return "Convicted candidate";
  return "Rejected candidate";
}

/* The Results cell: a one-line real summary per queue, nothing derived.
   `ledgerRow` is the candidate's newest ledger row when the ledger could be
   read - it is the only place stage_died exists. */
/* `ledgerIndex` is null when /api/ledger could not be read. That is a
   different fact from "this candidate has no recorded stage of death", and
   rendering both as an em dash told the reader the ledger was silent when it
   was merely unreachable. */
function pipeResults(row, ledgerRow, ledgerIndex) {
  if (row.kind === "certified") {
    const head = row.p2p === null || row.p2p === undefined
      ? el("span", { class: "faint" }, "no p2p count")
      : `${row.p2p} regression tests`;
    return el("span", { class: "pipe-cell" }, head,
      el("span", { class: "pipe-sub" },
        row.band ? `band ${row.band}` : "not calibrated"));
  }
  if (row.kind === "verified") {
    const parts = [];
    if (row.loc !== null && row.loc !== undefined) parts.push(`${row.loc} lines`);
    if (row.f2p !== null && row.f2p !== undefined) parts.push(`${row.f2p} failing`);
    if (row.p2p !== null && row.p2p !== undefined) parts.push(`${row.p2p} guards`);
    return parts.length
      ? el("span", { class: "pipe-cell" }, parts.join(" · "))
      : el("span", { class: "faint" }, "no measurements recorded");
  }
  const stage = ledgerRow && ledgerRow.stage_died;
  if (stage) return el("span", { class: "pipe-cell" }, "died at ", pipeMono(stage));
  return ledgerIndex
    ? el("span", { class: "faint" }, "no stage recorded")
    : withTooltip(el("span", { class: "faint" }, "ledger unavailable"),
        "/api/ledger did not answer, so the stage this candidate died at could not be read.");
}

/* The ledger holds the per-candidate detail the pipeline payload does not
   (stage_died, cost_usd, wall_seconds). It is an enrichment, so a failure
   degrades the drawer instead of the page: this never rejects. */
async function pipeLoadLedger() {
  try {
    const data = await fetchJSON("/api/ledger");
    const index = new Map();
    /* rows are newest first, so the first row seen per candidate is its last
       recorded fate - the same rule api.py uses to build the queues. */
    for (const r of data.rows || []) {
      const id = r.candidate_id;
      if (id && !index.has(id)) index.set(id, r);
    }
    return index;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------ drawer parts --- */

/* Delegates to the shared gateTable component: this page used to carry its
   own copy, with different column words and a different number format for
   the same /api/task/<id> fields. `narrow` stacks the note for a drawer. */
function pipeGateTable(gates) {
  return gateTable(gates, { narrow: true });
}

/* Evidence counts, using only fields the contract names. The mutation object
   has no documented shape, so it is not rendered here - the dossier owns it. */
function pipeEvidence(ev) {
  const probes = ev.probes || [];
  const det = ev.determinism || [];
  const rollouts = ev.rollouts || [];
  const history = ev.history || [];
  if (!probes.length && !det.length && !rollouts.length && !history.length) {
    return emptyState({
      title: "No evidence artifacts",
      why: "No gym, determinism or calibration artifact was written for this candidate.",
      next: "The full dossier lists every file the forge run produced.",
      icon: "database",
    });
  }
  const caught = probes.filter((p) => p.caught).length;
  const clean = det.filter((d) => d.clean).length;
  const pairs = defList([
    ["Gym probes", probes.length ? `${caught} of ${probes.length} caught` : null],
    ["Determinism", det.length ? `${clean} of ${det.length} runs clean` : null],
    ["Calibration rollouts", rollouts.length ? String(rollouts.length) : null],
    ["Ledger rows", history.length ? String(history.length) : null],
  ]);
  if (!history.length) return el("div", { class: "stack" }, pairs);
  return el("div", { class: "stack" }, pairs, dataTable({
    dense: true,
    columns: [
      { key: "stage_died", label: "Stage", render: (r) => (r.stage_died ? pipeMono(r.stage_died) : el("span", { class: "faint" }, "—")) },
      { key: "reason_code", label: "Reason", render: (r) => (r.reason_code ? pipeMono(r.reason_code) : el("span", { class: "faint" }, "—")) },
      { key: "accepted", label: "Accepted", align: "center",
        render: (r) => (r.accepted === "1" ? statusBadge("accepted") : statusBadge("rejected")) },
      { key: "created_at", label: "When", align: "right",
        sort: (r) => Date.parse(String(r.created_at || "").replace(" ", "T")) || 0,
        render: (r) => timeAgo(r.created_at) },
    ],
    rows: history,
    rowId: (r) => `${r.candidate_id}-${r.created_at}-${r.reason_code}`,
  }));
}

/* Lazily fetched evidence: the drawer must open short, so this only costs a
   request once the operator actually expands it. */
function pipeEvidenceBlock(id) {
  const slot = el("div", {});
  let done = false;
  const load = () => {
    slot.replaceChildren(loadingSkeleton({ rows: 3 }));
    return fetchJSON(`/api/task/${encodeURIComponent(id)}/evidence`)
      .then((ev) => { done = true; if (slot.isConnected) slot.replaceChildren(pipeEvidence(ev)); })
      .catch((err) => {
        done = false;
        if (slot.isConnected) {
          slot.replaceChildren(errorState("Evidence unavailable", err.message, load));
        }
      });
  };
  const block = disclosure("Evidence artifacts", slot);
  block.addEventListener("toggle", () => { if (block.open && !done) load(); });
  return block;
}

/* The certified half of the drawer, built from /api/task/<id>. */
function pipeCertifiedDetail(row, detail) {
  const gates = detail.gates || [];
  const passed = gates.filter((g) => g.passed).length;
  const reasons = detail.reasons || [];
  return [
    defList([
      ["Verdict", statusBadge(detail.verdict === "CERTIFIED" ? "certified" : "rejected",
        detail.verdict || "—")],
      ["Calibration band", row.band ? pipeMono(row.band) : el("span", { class: "faint" }, "not calibrated")],
      ["Gates", gates.length ? `${passed} of ${gates.length} passed` : null],
    ]),
    reasons.length
      ? el("div", { class: "stack-sm" },
          el("span", { class: "pipe-label" }, "Open reason codes"),
          el("div", { class: "cluster" },
            reasons.map((r) => statusBadge("failed", r, { mono: true }))))
      : null,
    detail.replay_cmd
      ? el("div", { class: "stack-sm" },
          el("span", { class: "pipe-label" }, "Replay"), cmdRow(detail.replay_cmd))
      : null,
    gates.length
      ? disclosure("Gate table", pipeGateTable(gates), { count: `${passed}/${gates.length}` })
      : null,
    pipeEvidenceBlock(row.id),
  ].filter(Boolean);
}

/* The rejected half: reason code, the stage it died at, cost and wall time -
   all of which live on the ledger row, not on /api/pipeline. */
function pipeRejectedDetail(row, ledger, reloadLedger) {
  if (!ledger) {
    return errorState("Ledger detail unavailable",
      "The ledger could not be read, so the stage, cost and wall time for this rejection are unknown.",
      reloadLedger);
  }
  const lr = ledger.get(row.id);
  if (!lr) {
    return emptyState({
      title: "No ledger row",
      why: `The ledger holds no row for ${row.id}, so the stage it died at is unknown.`,
      next: "Open the Ledger page to see what was recorded for this repository.",
      icon: "book-open",
    });
  }
  return defList([
    ["Reason code", lr.reason_code ? statusBadge("rejected", lr.reason_code, { mono: true })
      : el("span", { class: "faint" }, "none recorded")],
    ["Stage died", lr.stage_died ? pipeMono(lr.stage_died) : null],
    ["Cost (USD)", lr.cost_usd ? pipeMono(lr.cost_usd) : null],
    ["Wall seconds", lr.wall_seconds ? pipeMono(lr.wall_seconds) : null],
    ["Nearest duplicate", lr.nearest_dup ? pipeMono(lr.nearest_dup) : null],
  ]);
}

/* ------------------------------------------------------------ empty states --- */
function pipeEmpty(tab, filtered, clearAll) {
  if (filtered) {
    return emptyState({
      title: "No candidate matches these filters",
      why: "The search and the engine or repository filter exclude every row in this queue.",
      next: "Clear the filters to see the queue again.",
      action: button("Clear filters", { variant: "secondary", icon: "x", onClick: clearAll }),
      icon: "filter",
    });
  }
  if (tab === "certified") {
    return emptyState({
      title: "Nothing has been forged yet",
      why: "No certificate exists under graderside/, so the certified queue is empty.",
      next: "Forge a convicted candidate, then come back - the gates run as part of that job.",
      action: button("Go to Runs", { variant: "primary", icon: "play",
        onClick: () => { location.hash = "#/runs"; } }),
      icon: "seal",
    });
  }
  if (tab === "verified") {
    return emptyState({
      title: "No open candidates",
      why: "The mine runs hold no convicted candidate that has not already been forged.",
      next: "Mine a repository to source new candidates:",
      action: cmdRow(PIPE_MINE_CMD),
      icon: "package",
    });
  }
  if (tab === "rejected") {
    return emptyState({
      title: "No rejections recorded",
      why: "Rejection is recorded in the ledger as candidates are gated, and no row has been written yet.",
      next: "Rejected candidates appear here, with their reason code, as soon as a gate fires.",
      icon: "book-open",
    });
  }
  return emptyState({
    title: "The pipeline is empty",
    why: "No candidate has been mined, forged or rejected yet, so all three queues are empty.",
    next: "Mine a repository to put candidates into the pipeline:",
    action: cmdRow(PIPE_MINE_CMD),
    icon: "git-branch",
  });
}

/* ------------------------------------------------------------------- view --- */

VIEWS.pipeline = async (root) => {
  /* The queues ARE the page, so a failure there replaces the page with an
     error state that can retry itself. The ledger rides along in parallel
     because the drawer needs stage/cost/wall, but it resolves to null rather
     than throwing, so the page survives without it. */
  const ledgerLoad = pipeLoadLedger();
  let data;
  try {
    data = await fetchJSON("/api/pipeline");
  } catch (err) {
    root.replaceChildren(errorState("Pipeline queues unavailable",
      err.message, () => rerender()));
    return;
  }
  const loadedLedger = await ledgerLoad;
  const queues = data.queues || {};
  const all = pipeRowsFrom(queues);
  let ledger = loadedLedger;

  const nCertified = (queues.certified || []).length;
  const nVerified = (queues.candidates || []).length;
  const nRejected = (queues.rejected || []).length;
  const convicted = nCertified + nVerified;

  /* Four stages, four distinct numbers, and every word means the same thing
     here as it does on the chips below - a count must never appear twice under
     two labels, nor one label carry two counts.

       Sourced   = every candidate, the three queues together
       Convicted = survived conviction: Verified + Certified
       Verified  = convicted and execution-verified, not yet forged
       Certified = forged, with a certificate on disk

     Verified and Certified are disjoint and sum to Convicted, so the strip
     reads as the funnel it is rather than as a cumulative total repeated. */
  const strip = pipelineStages([
    { key: "sourced", label: "Sourced", count: all.length,
      note: "every candidate produced", state: all.length ? "done" : "idle" },
    { key: "convicted", label: "Convicted", count: convicted,
      note: "survived conviction", state: convicted ? "done" : "idle" },
    { key: "verified", label: "Verified", count: nVerified,
      note: "awaiting forge", state: nVerified ? "active" : "idle" },
    { key: "certified", label: "Certified", count: nCertified,
      note: "certificate written", state: nCertified ? "done" : "idle" },
  ]);

  /* Filter vocabularies come from the rows, never from a hardcoded list. */
  const engines = [...new Set(all.map((r) => r.engine).filter(Boolean))].sort();
  const repos = [...new Set(all.map((r) => r.repo).filter(Boolean))].sort();

  let tab = "all";
  let needle = "";
  let engine = "";
  let repo = "";
  let dateWin = "";
  let selectedId = null;
  let table = null;

  const search = searchInput({
    label: "Search candidates",
    placeholder: "Search id, engine, repository, reason…",
    onInput: (v) => { needle = v.trim().toLowerCase(); paint(); },
  });
  const engineSel = engines.length
    ? filterSelect("Engine", engines.map((e) => [e, e]),
        { allLabel: "All engines", onChange: (v) => { engine = v; paint(); } })
    : null;
  const repoSel = repos.length
    ? filterSelect("Repository", repos.map((r) => [r, r]),
        { allLabel: "All repositories", onChange: (v) => { repo = v; paint(); } })
    : null;

  /* created_at is present on certified and rejected rows; an unforged
     candidate carries no date, so matchWindow excludes it from a window
     rather than pretending it is recent. */
  const dateSel = dateFilter({ onChange: (v) => { dateWin = v; paint(); } });

  /* The clear-all lives in its own slot inside the toolbar: rebuilding the
     whole toolbar on every keystroke would tear the search field out of the
     document and drop the caret. */
  const clearSlot = el("div", { class: "cluster" });
  const toolbar = tableToolbar({ search, filters: [engineSel, repoSel, dateSel, clearSlot] });

  const segBox = segmented([
    ["all", "All", all.length],
    ["certified", "Certified", nCertified],
    ["verified", "Verified", nVerified],
    ["rejected", "Rejected", nRejected],
  ], { value: "all", ariaLabel: "Candidate state", onChange: (v) => { tab = v; paint(); } });
  const SEG_KEYS = ["all", "certified", "verified", "rejected"];

  const tableBox = el("div", {});

  const activeCount = () => (needle ? 1 : 0) + (engine ? 1 : 0) + (repo ? 1 : 0)
    + (dateWin ? 1 : 0);

  function clearAll() {
    engine = ""; repo = ""; dateWin = "";
    if (engineSel) engineSel.select.value = "";
    if (repoSel) repoSel.select.value = "";
    dateSel.select.value = "";
    search.input.value = "";
    /* let the component's own clear affordance re-sync, then repaint once */
    search.input.dispatchEvent(new Event("input", { bubbles: true }));
    needle = "";
    paint();
  }

  function matches(row) {
    if (needle && !pipeHaystack(row).includes(needle)) return false;
    if (engine && row.engine !== engine) return false;
    if (repo && row.repo !== repo) return false;
    if (!matchWindow(row.created_at, dateWin)) return false;
    return true;
  }

  function paint() {
    const base = all.filter(matches);
    const counts = {
      all: base.length,
      certified: base.filter((r) => r.kind === "certified").length,
      verified: base.filter((r) => r.kind === "verified").length,
      rejected: base.filter((r) => r.kind === "rejected").length,
    };
    /* counts are updated in place so a click on a chip keeps keyboard focus */
    segBox.querySelectorAll(".seg").forEach((b, i) => {
      const slot = b.querySelector(".seg-count");
      if (slot) slot.textContent = String(counts[SEG_KEYS[i]]);
    });

    const n = activeCount();
    if (n) {
      clearSlot.replaceChildren(button(`Clear filters (${n})`,
        { variant: "ghost", size: "sm", icon: "x", onClick: clearAll }));
    } else {
      clearSlot.replaceChildren();
    }

    renderTable(base.filter((r) => tab === "all" || r.kind === tab), n > 0);
  }

  function renderTable(rows, filtered) {
    table = dataTable({
      columns: [
        { key: "id", label: "Candidate", width: "26%",
          render: (r) => idCell(r.id, r.kind === "certified" ? `#/task/${r.id}` : undefined) },
        { key: "repo", label: "Repository",
          render: (r) => (r.repo ? pipeMono(r.repo) : el("span", { class: "faint" }, "—")) },
        { key: "engine", label: "Engine",
          render: (r) => (r.engine ? pipeMono(r.engine) : el("span", { class: "faint" }, "—")) },
        { key: "status", label: "Status", sort: pipeStatusText,
          render: pipeStatus },
        { key: "results", label: "Results", sort: false,
          render: (r) => pipeResults(r, ledger ? ledger.get(r.id) : null, ledger) },
        { key: "updated", label: "Updated", align: "right", sort: pipeStamp,
          render: (r) => timeAgo(r.created_at) },
      ],
      rows,
      rowId: (r) => r.id,
      selectedId,
      pageSize: 25,
      sort: { key: "updated", dir: -1 },
      onRowClick: openDetail,
      /* built only when it will be shown - it carries live controls */
      empty: rows.length ? null : pipeEmpty(tab, filtered, clearAll),
    });
    tableBox.replaceChildren(table);
  }

  /* Re-read the ledger after a failure, then refresh what depended on it. */
  function reloadLedger() {
    return pipeLoadLedger().then((index) => {
      if (!index) { toast("The ledger could not be read", false); return; }
      ledger = index;
      paint();
      const row = all.find((r) => r.id === selectedId);
      if (row) openDetail(row);
    });
  }

  /* The drawer never re-renders the table, so filters, page and scroll stay. */
  function openDetail(row) {
    selectedId = row.id;
    table?.setSelected?.(row.id);

    const body = el("div", { class: "stack" },
      defList([
        ["Candidate", pipeMono(row.id)],
        ["Repository", row.repo ? pipeMono(row.repo) : null],
        ["Engine", row.engine ? pipeMono(row.engine) : null],
        ["Status", pipeStatus(row)],
        ["Created", row.created_at ? pipeMono(fmtWhen(row.created_at)) : null],
      ]));

    if (row.kind === "certified") {
      /* the certificate detail is a second request: show it arriving */
      const slot = el("div", { class: "stack" }, loadingSkeleton({ rows: 4 }));
      const load = () => fetchJSON(`/api/task/${encodeURIComponent(row.id)}`)
        .then((detail) => {
          if (slot.isConnected) slot.replaceChildren(...pipeCertifiedDetail(row, detail));
        })
        .catch((err) => {
          if (slot.isConnected) {
            slot.replaceChildren(errorState("Certificate detail unavailable",
              err.message, () => { slot.replaceChildren(loadingSkeleton({ rows: 4 })); return load(); }));
          }
        });
      body.append(slot);
      load();
    } else if (row.kind === "rejected") {
      body.append(pipeRejectedDetail(row, ledger, reloadLedger));
    } else {
      body.append(
        defList([
          ["Lines changed", row.loc === null || row.loc === undefined ? null : String(row.loc)],
          ["Failing tests (f2p)", row.f2p === null || row.f2p === undefined ? null : String(row.f2p)],
          ["Guard tests (p2p)", row.p2p === null || row.p2p === undefined ? null : String(row.p2p)],
        ]),
        el("p", { class: "pipe-note" },
          "Convicted but unforged: no certificate exists yet, so there are no gates to show."));
    }

    const actions = [
      button("Copy candidate id", {
        variant: "ghost", icon: "copy",
        onClick: async () => {
          try { await navigator.clipboard.writeText(row.id); toast(`Copied ${row.id}`); }
          catch { toast("Clipboard blocked by the browser", false); }
        },
      }),
    ];
    if (row.kind === "certified") {
      actions.unshift(button("Open full dossier", {
        variant: "primary", icon: "external-link",
        onClick: () => { drawer.close(); location.hash = `#/task/${row.id}`; },
      }));
    } else if (row.kind === "verified") {
      actions.unshift(button("Forge it on Runs", {
        variant: "primary", icon: "play",
        onClick: () => { drawer.close(); location.hash = "#/runs"; },
      }));
    } else {
      actions.unshift(button("Open the ledger", {
        variant: "secondary", icon: "book-open",
        onClick: () => { drawer.close(); location.hash = "#/ledger"; },
      }));
    }

    const drawer = detailDrawer({
      title: row.id,
      subtitle: pipeKindLabel(row.kind),
      badge: pipeStatus(row),
      body,
      actions,
      width: row.kind === "certified" ? "lg" : "md",
      onClose: () => { selectedId = null; table?.setSelected?.(null); },
    });
  }

  root.replaceChildren(strip, toolbar, el("div", { class: "pipe-states" }, segBox), tableBox);
  paint();
};
