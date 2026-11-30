/* INNOFORGE console — Ledger.
   The audit surface over ledger.csv: every conviction attempt the factory has
   recorded, accepted or discarded, with the recorded row reachable in two
   clicks. Uses the shell (app.js) and the component system (components.js).
   Data contract: docs/CONSOLE_DATA.md — a ledger row has exactly ten fields
   and this page renders no eleventh. */
"use strict";

VIEWS.ledger = async (root) => {
  /* The ledger IS the page, so its failure is the page's failure and the
     router renders that. Certification is an overlay on top of it: when
     /api/pipeline cannot be read we say the status is unknown rather than
     implying "not certified". */
  const [led, pipe] = await Promise.all([
    fetchJSON("/api/ledger"),
    fetchJSON("/api/pipeline").catch(() => null),
  ]);

  const certKnown = !!pipe;
  const certIds = new Set((pipe?.queues?.certified ?? []).map((t) => t.id));

  /* The ten recorded columns, in ledger.csv order. The drawer reads this list
     so the record on screen is the record on disk, field for field. */
  const FIELDS = ["candidate_id", "repo", "engine", "stage_died", "reason_code",
                  "accepted", "nearest_dup", "cost_usd", "wall_seconds", "created_at"];

  /* A candidate id repeats across attempts, so position in the ledger is the
     only stable identity a row has. _key is never displayed. */
  const ROWS = led.rows.map((r, i) => ({ ...r, _key: String(i) }));

  /* api.py buckets a blank reason_code as UNKNOWN when it builds the taxonomy;
     the row itself keeps the blank. Normalise here so a taxonomy click and a
     filter agree on what they are matching. */
  const codeOf = (r) => r.reason_code || "UNKNOWN";
  const isAccepted = (r) => r.accepted === "1";
  const dash = () => el("span", { class: "faint" }, "—");

  if (!ROWS.length) {
    root.replaceChildren(emptyState({
      title: "The ledger has no events",
      why: "ledger.csv exists but holds no rows, so nothing has been convicted yet.",
      next: "Mine a repository from Pipeline — every attempt is appended here, accepted or not.",
      icon: "book-open",
      action: button("Open Pipeline", {
        variant: "primary", icon: "git-branch",
        onClick: () => { location.hash = "#/pipeline"; },
      }),
    }));
    return;
  }

  /* ------------------------------------------------------------- formatting */
  function money(v) {
    if (v === "" || v === null || v === undefined) return dash();
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(4) : String(v);
  }
  function wall(v) {
    if (v === "" || v === null || v === undefined) return dash();
    const n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    if (n < 60) return `${n < 10 ? n.toFixed(1) : Math.round(n)}s`;
    const m = Math.floor(n / 60);
    if (m < 60) return `${m}m ${Math.round(n % 60)}s`;
    return `${Math.floor(m / 60)}h ${m % 60}m`;
  }

  /* --------------------------------------------------------------- metrics */
  const rejected = led.total - led.accepted;
  const rate = Math.round(100 * led.accepted / Math.max(1, led.total));
  const metrics = metricRow(
    metric(led.total, "events recorded",
      { hint: "Every row in ledger.csv — accepted and discarded alike." }),
    metric(led.accepted, "accepted", { tone: "ok", sub: `${rate}% of events` }),
    /* EVENTS, not candidates: the ledger holds one row per conviction attempt,
       so a candidate rejected twice contributes two. The Workspace counts
       distinct candidates and will show a smaller number; both are correct,
       and each says which it is. */
    metric(rejected, "rejected", { tone: rejected ? "fail" : "", sub: "events" }),
    metric(led.taxonomy.length, "distinct reason codes"),
  );

  /* -------------------------------------------------------------- taxonomy */
  /* A code counts as an accept code when every row carrying it was accepted —
     derived from the rows, not from a hardcoded list of code names. */
  const codeAccepts = new Map();
  for (const r of ROWS) {
    const c = codeOf(r);
    const ok = isAccepted(r);
    codeAccepts.set(c, codeAccepts.has(c) ? codeAccepts.get(c) && ok : ok);
  }
  const maxCount = Math.max(1, ...led.taxonomy.map((t) => t.count));

  const taxHost = card();
  function paintTax() {
    taxHost.replaceChildren(el("div", { class: "tax-grid" }, led.taxonomy.map((t) => {
      const on = state.reason === t.code;
      const share = Math.round(100 * t.count / Math.max(1, led.total));
      return el("button", {
        class: `tax-row${codeAccepts.get(t.code) === true ? " is-accept" : ""}`,
        type: "button",
        "aria-pressed": String(on),
        title: `${t.code} — ${t.count} of ${led.total} events (${share}%)`
               + (on ? ". Selected; click to clear." : ". Click to filter the events below."),
        onclick: () => setReason(on ? "" : t.code),
      },
        el("span", { class: "tax-code" }, t.code),
        /* the bar is relative to the largest code, so the shape is readable
           even when one code dominates; --w carries the measured share */
        el("span", { class: "tax-meter" },
          el("span", { class: "tax-fill", style: `--w:${Math.round(100 * t.count / maxCount)}%` })),
        el("span", { class: "tax-n" }, String(t.count)));
    })));
  }

  /* ---------------------------------------------------------- filter state */
  const state = { q: "", repo: "", engine: "", outcome: "", reason: "", date: "",
                  view: "table", sel: null };
  const FILTER_KEYS = ["q", "repo", "engine", "outcome", "reason", "date"];
  const activeCount = () => FILTER_KEYS.filter((k) => state[k] !== "").length;

  function filtered() {
    const q = state.q.trim().toLowerCase();
    return ROWS.filter((r) =>
      (!state.repo || r.repo === state.repo)
      && (!state.engine || r.engine === state.engine)
      && (!state.outcome || r.accepted === state.outcome)
      && (!state.reason || codeOf(r) === state.reason)
      && matchWindow(r.created_at, state.date)
      && (!q || `${r.candidate_id} ${r.repo} ${r.engine} ${codeOf(r)}`.toLowerCase().includes(q)));
  }

  /* Option lists are derived from the rows on screen: a filter can never offer
     a repository or engine the ledger has never seen. */
  const uniq = (fn) => [...new Set(ROWS.map(fn).filter((v) => v !== "" && v !== null && v !== undefined))].sort();
  const repoOpts = uniq((r) => r.repo).map((v) => [v, v]);
  const engineOpts = uniq((r) => r.engine).map((v) => [v, v]);
  const outcomeOpts = [["1", "Accepted"], ["0", "Rejected"]]
    .filter(([v]) => ROWS.some((r) => r.accepted === v));
  const reasonOpts = led.taxonomy.map((t) => [t.code, `${t.code} (${t.count})`]);

  const searchNode = searchInput({
    placeholder: "Candidate, repository, engine or reason code…",
    label: "Search ledger events",
    onInput: (v) => { state.q = v; syncClear(); paintBody(); },
  });
  const repoF = filterSelect("Repository", repoOpts, {
    allLabel: "All repositories",
    onChange: (v) => { state.repo = v; syncClear(); paintBody(); },
  });
  const engineF = filterSelect("Engine", engineOpts, {
    allLabel: "All engines",
    onChange: (v) => { state.engine = v; syncClear(); paintBody(); },
  });
  const outcomeF = filterSelect("Outcome", outcomeOpts, {
    allLabel: "Any outcome",
    onChange: (v) => { state.outcome = v; syncClear(); paintBody(); },
  });
  const reasonF = filterSelect("Reason code", reasonOpts, {
    allLabel: "All reason codes",
    onChange: (v) => setReason(v),
  });
  /* created_at is an ISO string on every ledger row, so the window filter is
     real here - matchWindow excludes a row with no date rather than guessing. */
  const dateF = dateFilter({
    onChange: (v) => { state.date = v; syncClear(); paintBody(); },
  });
  const viewToggle = segmented([["table", "Table"], ["timeline", "Timeline"]], {
    value: "table", ariaLabel: "Event view",
    onChange: (v) => { state.view = v; paintBody(); },
  });

  const bar = tableToolbar({
    search: searchNode,
    filters: [repoF, engineF, outcomeF, reasonF, dateF],
    actions: [viewToggle],
    /* active:1 builds the clear control once; syncClear() reveals it only when
       something is actually set, so typing never rebuilds the toolbar and the
       search caret survives every keystroke. */
    onClear: clearAll,
    active: 1,
  });
  const clearBtn = bar.querySelector(".toolbar-filters > .btn");

  function syncClear() {
    const n = activeCount();
    clearBtn.classList.toggle("led-hidden", n === 0);
    clearBtn.querySelector(".btn-label").textContent = `Clear filters (${n})`;
  }

  /* The taxonomy chart and the Reason code select are two handles on one piece
     of state, so both go through here. */
  function setReason(code) {
    state.reason = code;
    reasonF.select.value = code;
    syncClear(); paintTax(); paintBody();
  }

  function resetSelects() {
    state.repo = ""; state.engine = ""; state.outcome = ""; state.reason = "";
    state.date = "";
    repoF.select.value = ""; engineF.select.value = "";
    outcomeF.select.value = ""; reasonF.select.value = "";
    dateF.select.value = "";
  }
  function setSearch(text) {
    searchNode.input.value = text;
    /* dispatching keeps searchInput's own clear-button state in sync */
    searchNode.input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function clearAll() {
    resetSelects();
    setSearch("");
    syncClear(); paintTax(); paintBody();
  }
  function focusCandidate(id) {
    resetSelects();
    setSearch(id);
    syncClear(); paintTax(); paintBody();
    toast(`Ledger filtered to ${id}`);
  }

  /* ------------------------------------------------------------------ table */
  const eventsHead = sectionHeader("Events", {
    count: ROWS.length,
    description: "Newest first. Open a row for the recorded event and the candidate's other attempts.",
  });
  /* The certification overlay has its own fetch, and its failure is not the
     ledger's failure. Say so on the page surface too: without it no row can
     link to a certificate, and a reader would otherwise read the missing
     links as "nothing here was certified". */
  const certDown = certKnown ? null : el("p", { class: "led-note led-note-page" },
    "Certificate links are unavailable: /api/pipeline did not answer, so no row "
    + "below can open its task page. The recorded ledger fields are unaffected.");
  const countNode = eventsHead.querySelector(".section-count");
  const bodyHost = el("div", {});
  let tableRef = null;

  const columns = [
    { key: "candidate_id", label: "Candidate", width: "180px",
      /* links only where a certificate actually exists to link to */
      render: (r) => {
        const cell = idCell(r.candidate_id,
          certIds.has(r.candidate_id) ? `#/task/${r.candidate_id}` : undefined);
        cell.classList.add("led-id");   /* an id is one token; never hyphen-wrapped */
        return cell;
      } },
    { key: "repo", label: "Repository", render: (r) => r.repo || dash() },
    { key: "engine", label: "Engine", render: (r) => r.engine || dash() },
    { key: "stage_died", label: "Stage", mono: true, render: (r) => r.stage_died || dash() },
    { key: "outcome", label: "Outcome",
      sort: (r) => (isAccepted(r) ? "ACCEPTED" : codeOf(r)),
      render: (r) => (isAccepted(r)
        ? statusBadge("accepted")
        : statusBadge("rejected", codeOf(r), { mono: true })) },
    { key: "cost_usd", label: "Cost USD", align: "right", mono: true, render: (r) => money(r.cost_usd) },
    { key: "wall_seconds", label: "Wall", align: "right", render: (r) => wall(r.wall_seconds) },
    /* sort on parsed milliseconds: the table's numeric sniffer reads an ISO
       string as its leading year, which would make every row compare equal */
    { key: "created_at", label: "When", align: "right",
      sort: (r) => Date.parse(r.created_at) || 0,
      render: (r) => timeAgo(r.created_at) },
  ];

  const TIMELINE_MAX = 150;

  /* The timeline prints the recorded timestamp rather than timeAgo(): a
     timeline is read as a sequence, and timeAgo's hover bubble would widen
     the drawer's scroll area by the width of the bubble. */
  function timelineItem(r) {
    return {
      when: fmtWhen(r.created_at) || "—",
      title: el("span", { class: "mono-id" }, r.candidate_id),
      detail: [r.repo, r.engine, r.stage_died ? `died ${r.stage_died}` : null, codeOf(r)]
        .filter(Boolean).join(" · "),
      tone: isAccepted(r) ? "accepted" : "rejected",
      href: certIds.has(r.candidate_id) ? `#/task/${r.candidate_id}` : undefined,
    };
  }

  /* activityTimeline only wraps a row in .timeline-link when the item carries
     an href, and the component's row layout hangs off that wrapper. Events
     without a certificate have nowhere to link, so mark those rows and let
     ledger.css lay them out the same way. */
  function ledgerTimeline(items) {
    const ol = activityTimeline(items);
    ol.querySelectorAll(".timeline-item").forEach((li) => {
      if (!li.querySelector(":scope > .timeline-link")) li.classList.add("led-tl-plain");
    });
    return ol;
  }

  function paintBody() {
    const rows = filtered();
    countNode.textContent = String(rows.length);
    tableRef = null;
    if (!rows.length) {
      bodyHost.replaceChildren(emptyState({
        title: "No events match these filters",
        why: `${activeCount()} active filter${activeCount() === 1 ? "" : "s"} narrow `
             + `${ROWS.length} recorded events down to none.`,
        next: "Clear the filters to read the whole ledger again.",
        icon: "filter",
        action: button("Clear filters", { variant: "secondary", icon: "x", onClick: clearAll }),
      }));
      return;
    }
    if (state.view === "timeline") {
      const shown = rows.slice(0, TIMELINE_MAX);
      bodyHost.replaceChildren(el("div", { class: "stack-sm" },
        card(ledgerTimeline(shown.map(timelineItem))),
        rows.length > shown.length
          ? el("p", { class: "led-more" },
              `Newest ${shown.length} of ${rows.length} matching events. `
              + "Narrow the filters, or use the table view to page through all of them.")
          : null));
      return;
    }
    tableRef = dataTable({
      columns, rows, dense: true, pageSize: 50,
      rowId: (r) => r._key,
      selectedId: state.sel,
      sort: { key: "created_at", dir: -1 },
      onRowClick: openEvent,
      /* a caption is also the table's provenance line — and dataTable appends
         a literal "null" text node when it is omitted, so it always carries one */
      caption: `${rows.length} of ${ROWS.length} rows from ledger.csv`,
    });
    bodyHost.replaceChildren(tableRef);
  }

  /* ----------------------------------------------------------- event drawer */
  function openEvent(r) {
    state.sel = r._key;
    tableRef?.setSelected?.(r._key);

    const accepted = isAccepted(r);
    const hasCert = certIds.has(r.candidate_id);
    const related = ROWS.filter((o) => o.candidate_id === r.candidate_id && o._key !== r._key);

    const certNote = certKnown
      ? (hasCert ? null : el("p", { class: "led-note" },
          "No certificate is recorded for this candidate id, so there is no task page to open."))
      : el("p", { class: "led-note" },
          "Certification status is unavailable: /api/pipeline did not answer.");

    const body = [
      /* field names, not friendly labels: this pane is meant to be checkable
         against ledger.csv line by line */
      defList(FIELDS.map((f) => [f,
        f === "candidate_id" ? idCell(r.candidate_id) : (r[f] === "" ? null : r[f])]),
        { mono: true }),
      certNote,
      disclosure("Related events for this candidate",
        related.length
          ? ledgerTimeline(related.map(timelineItem))
          : emptyState({
              title: "No other events",
              why: "This is the only row the ledger holds for this candidate id.",
              next: "Further attempts on the same candidate are appended here as they run.",
              icon: "book-open",
            }),
        { count: related.length, open: related.length > 0 }),
    ];

    const actions = [];
    if (hasCert) {
      actions.push(button("Open certificate", {
        variant: "primary", icon: "seal",
        onClick: () => { layer.close(); location.hash = `#/task/${r.candidate_id}`; },
      }));
    }
    actions.push(button("Filter to this candidate", {
      variant: "secondary", icon: "filter",
      onClick: () => { layer.close(); focusCandidate(r.candidate_id); },
    }));

    const layer = detailDrawer({
      title: r.candidate_id,
      subtitle: [r.repo, r.engine].filter(Boolean).join(" · ") || "ledger event",
      badge: accepted ? statusBadge("accepted") : statusBadge("rejected", codeOf(r), { mono: true }),
      body, actions, width: "md",
      onClose: () => { state.sel = null; tableRef?.setSelected?.(null); },
    });
  }

  /* ----------------------------------------------------------------- render */
  paintTax();
  syncClear();
  paintBody();

  /* replaceChildren is the raw DOM API, not el(): a null child would be
     stringified into a literal "null" text node, so the list is filtered. */
  root.replaceChildren(...[
    metrics,
    /* <details open> so it is expanded everywhere; CSS hides the summary on a
       laptop and shows it on a phone, where the taxonomy would otherwise push
       the events themselves off the first screen. */
    el("details", { class: "led-tax-fold", open: "" },
      el("summary", {}, icon("filter"),
        el("span", {}, `Reason taxonomy · ${led.taxonomy.length} codes`)),
      sectionHeader("Reason taxonomy", {
        count: led.taxonomy.length,
        description: "Every outcome code in the ledger and its share. Select one to filter the events below.",
      }),
      taxHost),
    eventsHead,
    certDown,
    bar,
    bodyHost,
  ].filter(Boolean));
};
