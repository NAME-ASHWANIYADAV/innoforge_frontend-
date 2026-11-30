/* INNOFORGE console - Runs page.
   Uses the shell (app.js) and the component system (components.js).
   Data contract: docs/CONSOLE_DATA.md - render only fields listed there.

   This is the execution-monitoring surface: launch a run, watch the fleet,
   open one run to follow its log. Two timers live here and both are owned:
     RUNS_LOG_TIMER  - the drawer's incremental log follower (drawer-scoped)
     RUNS_LIST_TIMER - the runs-list refresher (page-scoped)
   The shell never tears a page down - it replaces the children of #pageBody -
   so neither the epoch nor an onClose callback fires when the user simply
   navigates away. Every tick therefore asks stillMounted(): a newer entry
   (epoch) or nodes that have left the document both retire the timers, and
   retire() also closes a drawer that would otherwise hang over the next
   page. Without that check these two intervals poll forever. */
"use strict";

/* ---------- runs ---------- */

/* Bumped on every entry to the page; any tick from an older entry retires. */
let RUNS_EPOCH = 0;
let RUNS_LOG_TIMER = null;
let RUNS_LIST_TIMER = null;
/* A drawer lives on <body>, so one opened here outlives a route change. */
let RUNS_DRAWER = null;

function runsStopLog() {
  if (RUNS_LOG_TIMER) { clearInterval(RUNS_LOG_TIMER); RUNS_LOG_TIMER = null; }
}
function runsStopList() {
  if (RUNS_LIST_TIMER) { clearInterval(RUNS_LIST_TIMER); RUNS_LIST_TIMER = null; }
}

/* The job kinds the API accepts, and which of them take the single writer
   lock (gauntlet/console/jobs.py: one mutating run at a time). */
const RUNS_KINDS = ["forge", "calibrate", "mine", "gym", "intake", "regauntlet", "verify"];
const RUNS_WRITER_KINDS = ["intake", "mine", "forge", "calibrate", "gym"];
const RUNS_LIVE = ["running", "queued"];

const runsIsLive = (j) => RUNS_LIVE.includes(j.status);

/* A fingerprint of the fleet. The list poll repaints only when this changes,
   so a user's sort order and page are not yanked away every few seconds. */
function runsSignature(jobs) {
  return (jobs || [])
    .map((j) => `${j.id}:${j.status}:${j.returncode}:${j.ended_at}`).join("|");
}

/* The real CLI for the empty state, built from the repos and tasks the API
   actually reports. Angle brackets appear only when there is nothing to name -
   a syntax template, never an invented repo or task id. */
function runsCli(repos, taskIds) {
  const repo = repos && repos.length ? repos[0] : "<repo>";
  const task = taskIds && taskIds.length ? taskIds[0] : "<task-id>";
  return `gauntlet forge --repo config/repos/${repo}.repo.yaml`
       + ` --task ${task} --spec-mode llm --calibrate`;
}

VIEWS.runs = async (root) => {
  /* Entering the page retires anything the previous entry left running. */
  RUNS_EPOCH += 1;
  const epoch = RUNS_EPOCH;
  runsStopLog();
  runsStopList();
  /* A run drawer left open when the user navigated away would hang over the
     page we are about to render, pointing at a job from the previous visit. */
  if (RUNS_DRAWER) { RUNS_DRAWER.close(); RUNS_DRAWER = null; }

  /* The fleet is the page: let this one throw so the router renders the error. */
  let data = await fetchJSON("/api/jobs");

  /* Secondary regions degrade on their own rather than taking the page down:
     overview only feeds the task-id datalist, budgets only the meters. */
  const [ovRes, budgetRes] = await Promise.allSettled([
    fetchJSON("/api/overview"), fetchJSON("/api/budgets"),
  ]);
  const taskIds = ovRes.status === "fulfilled"
    ? (ovRes.value.certified || []).map((c) => c.id) : [];

  const readOnly = data.read_only === true;
  /* /api/jobs reports the repositories the job runner can write to, which is
     an empty list on the read-only deployment. /api/overview lists the
     configured repositories either way, so fall back to it - otherwise the
     cloud console shows an empty Repository select and a CLI example reading
     `config/repos/<repo>.repo.yaml` when it knows the real names. */
  const repos = (data.repos && data.repos.length)
    ? data.repos
    : (ovRes.status === "fulfilled"
        ? (ovRes.value.repos || []).map((r) => r.name) : []);

  /* ------------------------------------------------------------- launch ---
     One row of labelled controls in one bordered surface. The controls are
     the same five parameters POST /api/jobs accepts, nothing more. */
  /* "Command to run", not "Command": the runs table below has its own Command
     filter, and two controls on one page answering to the same name is both a
     usability problem and an ambiguous accessible name. */
  const kindSel = filterSelect("Command to run", RUNS_KINDS.map((k) => [k, k]), { value: "forge" });
  const repoSel = filterSelect("Repository", repos.map((r) => [r, r]), { value: repos[0] || "" });
  const specSel = filterSelect("Spec", [["template", "template"], ["llm", "llm"]],
    { value: "template" });

  const taskInput = el("input", {
    class: "input runs-task-input", type: "text", list: "runsTaskIds",
    placeholder: taskIds[0] || "task id", "aria-label": "Task id",
    autocomplete: "off", spellcheck: "false",
  });
  const taskField = el("label", { class: "filter-select runs-task" },
    el("span", { class: "filter-select-label" }, "Task id"),
    taskInput,
    el("datalist", { id: "runsTaskIds" }, taskIds.map((t) => el("option", { value: t }))));

  const calibrateBox = el("input", { type: "checkbox" });
  const replayBox = el("input", { type: "checkbox" });

  /* button() restores its own `disabled` when an async onClick settles, so
     re-assert the real availability once the click is over - a launch that
     took the writer lock must leave the control disabled. */
  const launchBtn = button("Launch", {
    variant: "primary", icon: "play",
    onClick: () => launch().finally(() => setTimeout(
      () => { if (stillMounted()) applyLaunchState(data); }, 0)),
  });
  launchBtn.classList.add("runs-launch-go");

  /* Why the launch controls are unavailable, when they are. State, not
     feedback - feedback goes through toast(). A disabled button is not
     focusable, so its reason would never reach a screen reader; role=status
     announces the sentence when it appears. applyLaunchState writes it only
     when it actually changes, so the 3s list poll cannot re-announce it. */
  const launchNote = el("p", { class: "runs-note", role: "status" });

  const launchSurface = card(
    el("div", { class: "runs-launch" },
      kindSel, repoSel, taskField, specSel,
      el("label", { class: "switch" }, calibrateBox, "calibrate"),
      el("label", { class: "switch" }, replayBox, "replay (offline)"),
      launchBtn),
    launchNote,
    /* On the read-only deployment the honest next step is the terminal. */
    readOnly ? el("div", { class: "runs-note-cmd" }, cmdRow(runsCli(repos, taskIds))) : null);

  /* ------------------------------------------------------------- regions --- */
  const metricsHost = el("div", { class: "runs-metrics" });
  const headHost = el("div", {});
  const tableHost = el("div", {});
  const budgetHost = el("div", {});

  /* Is this entry of the page still the live one? The epoch catches a second
     entry; isConnected catches the ordinary case of the user navigating to
     another route, which the shell performs by swapping #pageBody's children
     without telling the page anything. */
  function stillMounted() { return epoch === RUNS_EPOCH && tableHost.isConnected; }
  function retire() {
    runsStopList();
    runsStopLog();
    if (RUNS_DRAWER) { RUNS_DRAWER.close(); RUNS_DRAWER = null; }
  }

  let lastSig = "";
  let selectedId = null;
  /* Non-empty while launching is unavailable; also the guard that keeps the
     POST from being attempted at all on the read-only deployment. */
  let launchBlock = "";

  /* ---------------------------------------------------------- launch POST --- */
  async function launch() {
    if (launchBlock) {
      toast(launchNote.textContent || "Launching is unavailable here", false);
      return;
    }
    const kind = kindSel.select.value;
    const params = {
      repo: repoSel.select.value,
      task: taskInput.value.trim(),
      spec_mode: specSel.select.value,
      calibrate: calibrateBox.checked,
      replay: replayBox.checked,
    };
    try {
      const res = await fetchJSON("/api/jobs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, params }),
      });
      toast(`${kind} launched`);
      const fresh = await refresh();
      /* Open the new run straight away: the log is the point of launching. */
      const started = (fresh.jobs || []).find((j) => j.id === res.id);
      if (started) openRun(started);
    } catch (err) {
      toast(err.message || "Launch failed", false);
    }
  }

  async function cancelRun(id) {
    try {
      await fetchJSON(`/api/jobs/${id}/cancel`, { method: "POST" });
      toast("Cancel signalled");
      await refresh();
    } catch (err) {
      /* The API answers 409 when the run is already past cancelling. */
      const msg = String(err.message || "");
      toast(msg.includes("409") ? "That run is no longer cancellable" : (msg || "Cancel failed"),
        false);
    }
  }

  /* ----------------------------------------------------------- the drawer ---
     Progressive disclosure: the row carries the summary, the drawer carries
     the command line and the log. */
  function runOverview(j) {
    return defList([
      ["Run", el("span", { class: "mono" }, j.id)],
      ["Command", j.kind],
      ["Status", runStatusBadge(j)],
      ["Exit code", j.returncode === null || j.returncode === undefined
        ? null : el("span", { class: "mono" }, String(j.returncode))],
      ["Started", timeAgo(j.started_at)],
      ["Ended", j.ended_at ? timeAgo(j.ended_at) : null],
      ["Duration", el("span", { class: "mono" }, duration(j.started_at, j.ended_at))],
      ["Writer", j.writer ? "Yes — holds the single writer lock" : "No — read-only run"],
    ]);
  }

  /* logViewer owns copy, filter, tail/expand and level colouring. A live log
     is re-rendered when new bytes arrive, so carry the user's filter and
     expand choice across the re-render rather than resetting them. */
  function logState(node) {
    if (!node) return null;
    const input = node.querySelector(".log-bar input");
    const tools = [...node.querySelectorAll(".log-bar-tools .btn")];
    return {
      needle: input ? input.value : "",
      expanded: tools.some((b) => b.textContent.includes("Show tail only")),
    };
  }
  function applyLogState(node, st) {
    if (!node || !st) return;
    if (st.expanded) {
      [...node.querySelectorAll(".log-bar-tools .btn")]
        .find((b) => b.textContent.startsWith("Show all "))?.click();
    }
    if (st.needle) {
      const input = node.querySelector(".log-bar input");
      if (input) {
        input.value = st.needle;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
  }

  function openRun(job) {
    /* detailDrawer replaces an open drawer silently - without calling its
       onClose - so stop the previous follower here, not only on close. */
    runsStopLog();

    let current = job;
    let offset = 0;
    let buffer = "";
    let logView = null;

    /* .runs-overview is what lets runs.css reach the monospace values in this
       deflist; components.css scopes .mono to table cells. */
    const overviewHost = el("div", { class: "runs-overview" }, runOverview(current));
    const logHost = el("div", {}, loadingSkeleton({ rows: 3 }));
    const footHost = el("div", { class: "cluster" });

    const drawer = detailDrawer({
      title: current.id,
      subtitle: current.kind,
      badge: runStatusBadge(current),
      width: "lg",
      body: [overviewHost, cmdRow(current.cmd), logHost],
      actions: [footHost],
      onClose: () => { runsStopLog(); RUNS_DRAWER = null; },  /* a leaked follower is a real bug here */
    });
    RUNS_DRAWER = drawer;

    function paintFoot() {
      footHost.replaceChildren(runsIsLive(current)
        ? button("Cancel run", {
            variant: "destructive", size: "sm", icon: "square",
            onClick: () => cancelRun(current.id),
          })
        : el("span", { class: "faint" }, `Run finished ${duration(current.started_at, current.ended_at)} after it started`));
    }

    function paintLog() {
      if (!buffer) {
        logHost.replaceChildren(emptyState({
          title: "No output yet",
          why: runsIsLive(current)
            ? "The run has not written anything to its log file yet."
            : "This run finished without writing a log file.",
          next: runsIsLive(current)
            ? "Lines appear here as the process writes them."
            : "The command line above is the exact argv that ran.",
          icon: "terminal",
        }));
        return;
      }
      const keep = logState(logHost.firstElementChild);
      const viewer = logViewer(buffer, {
        title: `${current.kind} log`,
        tail: 200,
        follow: runsIsLive(current),
      });
      logHost.replaceChildren(viewer);
      applyLogState(viewer, keep);
      logView = viewer;
    }

    /* Appending keeps the reader's scroll position, their filter and their
       expand state. Rebuilding the viewer on every two-second chunk - which
       is what the replay above is compensating for - threw them back to the
       top of the log each time. Only fall back to a rebuild when there is no
       viewer yet (the first chunk, or after an empty-state render). */
    function appendLog(chunk) {
      if (logView && logView.isConnected && logView.appendLines) logView.appendLines(chunk);
      else paintLog();
    }

    function paintHead() {
      overviewHost.replaceChildren(runOverview(current));
      const eyebrow = drawer.panel.querySelector(".drawer-eyebrow");
      if (eyebrow) {
        eyebrow.replaceChildren(el("span", {}, current.kind), runStatusBadge(current));
      }
      paintFoot();
    }

    /* Has this follower stopped being the live one? Two ways: the route
       changed (then retire, because nothing else will), or a newer drawer
       replaced this one and now owns RUNS_LOG_TIMER (then touch nothing -
       clearing the timer here would freeze the log the user is watching).
       Re-checked after every await: a reply can land after either happens. */
    function stale() {
      if (!stillMounted()) { retire(); return true; }
      return RUNS_DRAWER !== drawer;
    }

    /* One incremental read of the log, appended to what we already hold. */
    async function tick() {
      if (stale()) return;
      let res;
      try {
        res = await fetchJSON(`/api/jobs/${current.id}?offset=${offset}`);
      } catch (err) {
        if (stale()) return;
        runsStopLog();
        logHost.replaceChildren(errorState("Could not read this log",
          err.message, () => { offset = 0; buffer = ""; startFollow(); }));
        return;
      }
      if (stale()) return;
      /* The local API returns the job fields flat beside {log, log_end}; the
         documented shape is {job, log, offset}. Read whichever is present. */
      const job2 = res.job || res;
      const chunk = typeof res.log === "string" ? res.log : "";
      const next = typeof res.log_end === "number" ? res.log_end
        : typeof res.offset === "number" ? res.offset
        : offset + new TextEncoder().encode(chunk).length;

      const wasLive = runsIsLive(current);
      if (job2 && job2.status) {
        /* Take only the documented job fields; the flat response also carries
           the log payload and we do not want it on the job object. */
        current = {
          ...current,
          kind: job2.kind ?? current.kind,
          status: job2.status,
          writer: job2.writer ?? current.writer,
          returncode: job2.returncode ?? null,
          started_at: job2.started_at ?? current.started_at,
          ended_at: job2.ended_at ?? null,
          cmd: job2.cmd ?? current.cmd,
        };
      }
      if (chunk) {
        const first = buffer === "";
        buffer += chunk; offset = next;
        if (first) paintLog(); else appendLog(chunk);
      } else if (buffer === "") paintLog();

      if (!runsIsLive(current)) {
        runsStopLog();
        paintHead();
        if (wasLive) refresh().catch(() => { /* the list poll retries */ });
      }
    }

    function startFollow() {
      runsStopLog();
      paintFoot();
      if (runsIsLive(current)) RUNS_LOG_TIMER = setInterval(tick, 1000);
      tick();
    }

    startFollow();
    selectedId = current.id;
    tableHost.firstElementChild?.setSelected?.(current.id);
  }

  /* ------------------------------------------------------------- painting --- */
  function runStatusBadge(j) {
    /* A failure carries its exit code in the badge, where it is read. */
    const exit = j.status === "failed" && j.returncode !== null && j.returncode !== undefined
      ? `Failed · exit ${j.returncode}` : undefined;
    return statusBadge(j.status, exit);
  }

  function targetCell(j) {
    /* --repo / --task are parsed out of the recorded argv. A flag that is not
       in the command line is an em dash, never a guess. */
    const t = parseCmd(j.cmd);
    if (!t.repo && !t.task) return el("span", { class: "faint" }, "—");
    return el("span", { class: "runs-target" },
      el("span", { class: "mono truncate" }, t.task || "—"),
      el("span", { class: "runs-target-repo mono" }, t.repo || "—"));
  }

  /* --------------------------------------------------------------- filters ---
     Built ONCE, outside paint(): the jobs poll repaints every two seconds, and
     rebuilding these nodes would steal the caret mid-keystroke and drop an
     open select. paint() only ever re-renders the table body from filtered().
     Every option list is derived from the jobs actually on screen, so a filter
     can never offer a command or a status this console has never run.        */
  const runsFilter = { q: "", status: "", kind: "", date: "" };
  const runsFilterKeys = ["q", "status", "kind", "date"];
  const runsActive = () => runsFilterKeys.filter((k) => runsFilter[k] !== "").length;

  function runsFiltered(jobs) {
    const q = runsFilter.q.trim().toLowerCase();
    return jobs.filter((j) => {
      if (runsFilter.status && j.status !== runsFilter.status) return false;
      if (runsFilter.kind && j.kind !== runsFilter.kind) return false;
      if (!matchWindow(j.started_at, runsFilter.date)) return false;
      if (!q) return true;
      const t = parseCmd(j.cmd);
      return `${j.id} ${j.kind} ${j.status} ${t.repo || ""} ${t.task || ""}`
        .toLowerCase().includes(q);
    });
  }

  const runsSearch = searchInput({
    placeholder: "Run id, command, repository or task…",
    label: "Search runs",
    onInput: (v) => { runsFilter.q = v; syncRunsClear(); repaintTable(); },
  });
  const statusF = filterSelect("Status", [], {
    allLabel: "Any status",
    onChange: (v) => { runsFilter.status = v; syncRunsClear(); repaintTable(); },
  });
  const kindF = filterSelect("Command", [], {
    allLabel: "All commands",
    onChange: (v) => { runsFilter.kind = v; syncRunsClear(); repaintTable(); },
  });
  const runsDateF = dateFilter({
    onChange: (v) => { runsFilter.date = v; syncRunsClear(); repaintTable(); },
  });

  function clearRunsFilters() {
    for (const k of runsFilterKeys) runsFilter[k] = "";
    runsSearch.input.value = "";
    runsSearch.classList.remove("has-value");
    statusF.select.value = ""; kindF.select.value = ""; runsDateF.select.value = "";
    syncRunsClear(); repaintTable();
  }

  /* active:1 builds the clear control once; it is then shown or hidden, so a
     keystroke never rebuilds the toolbar it was typed into. */
  const runsBar = tableToolbar({
    search: runsSearch,
    filters: [statusF, kindF, runsDateF],
    onClear: clearRunsFilters,
    active: 1,
  });
  const runsClearBtn = runsBar.querySelector(".toolbar-filters .btn-ghost");
  function syncRunsClear() {
    const n = runsActive();
    if (!runsClearBtn) return;
    runsClearBtn.hidden = n === 0;
    const label = runsClearBtn.querySelector(".btn-label");
    if (label) label.textContent = `Clear filters (${n})`;
  }
  syncRunsClear();

  /* Refresh a select's options in place, keeping the current choice when it
     still exists - a poll that discovers a new command must not reset it. */
  function syncOptions(node, values, allLabel) {
    const want = values.join("\u0000");
    if (node.dataset.opts === want) return;
    node.dataset.opts = want;
    const keep = node.select.value;
    node.select.replaceChildren(
      el("option", { value: "" }, allLabel),
      ...values.map((v) => el("option", { value: v }, v)));
    node.select.value = values.includes(keep) ? keep : "";
  }

  function buildTable(jobs, total) {
    const filteredOut = total !== undefined && total > 0 && jobs.length === 0;
    return dataTable({
      dense: true,
      pageSize: 25,
      sort: { key: "started_at", dir: -1 },   /* newest first */
      rows: jobs,
      rowId: (j) => j.id,
      selectedId,
      onRowClick: (j) => openRun(j),
      /* The caption names the affordance for a screen reader - and dataTable
         appends its caption slot unconditionally, so omitting it would leave
         a stray text node at the top of the table. */
      caption: "Click a run to open its command line and log.",
      columns: [
        /* .id-text wraps anywhere, which lets an auto-layout table squeeze the
           column to one character per line; hold the id on one line. */
        { key: "id", label: "Run", width: "16%",
          render: (j) => el("span", { class: "nowrap" }, idCell(j.id)) },
        { key: "kind", label: "Command", mono: true, width: "12%" },
        { key: "target", label: "Target", width: "26%",
          sort: (j) => { const t = parseCmd(j.cmd); return `${t.repo || ""} ${t.task || ""}`; },
          render: targetCell },
        { key: "status", label: "Status", width: "15%", render: runStatusBadge },
        { key: "started_at", label: "Started", width: "11%",
          render: (j) => timeAgo(j.started_at) },
        { key: "duration", label: "Duration", align: "right", width: "11%",
          sort: (j) => (j.ended_at || Date.now() / 1000) - (j.started_at || 0),
          render: (j) => el("span", { class: "mono" }, duration(j.started_at, j.ended_at)) },
        { key: "actions", label: "", align: "right", sort: false,
          render: (j) => (runsIsLive(j)
            ? button("Cancel", { variant: "destructive", size: "sm",
                onClick: () => cancelRun(j.id) })
            : null) },
      ],
      empty: filteredOut ? emptyState({
        title: "No runs match these filters",
        why: `All ${total} recorded run${total === 1 ? " is" : "s are"} filtered out by the current search and filters.`,
        next: "Clear the filters to see every run.",
        icon: "filter",
        action: button("Clear filters", { variant: "secondary", icon: "x",
          onClick: clearRunsFilters }),
      }) : emptyState({
        title: "No runs recorded",
        why: readOnly
          ? "This deployment serves the artifact snapshot; it never executes the pipeline."
          : "Nothing has been launched from this console, and no previous run is on disk.",
        next: readOnly
          ? "Run the pipeline from a local checkout and this table fills in."
          : "Launch one from the form above, or from a terminal:",
        icon: "terminal",
        action: el("div", { class: "runs-empty-cmd" }, cmdRow(runsCli(repos, taskIds))),
      }),
    });
  }

  /* Launch availability: read-only deployment, single-writer lock, or no
     repositories to point a run at. Disabled with the reason, never hidden. */
  function applyLaunchState(d) {
    const kind = kindSel.select.value;
    launchBlock = readOnly ? "read-only"
      : !repos.length ? "no-repos"
      : (d && d.writer_busy && RUNS_WRITER_KINDS.includes(kind)) ? "writer-busy" : "";
    launchBtn.disabled = launchBlock !== "";
    for (const n of [kindSel.select, repoSel.select, specSel.select, taskInput,
                     calibrateBox, replayBox]) {
      n.disabled = readOnly;
    }
    const note = launchBlock === "read-only"
      ? "This deployment is read-only: it serves the artifact snapshot and cannot start a run. Launch from a local checkout of the repository."
      : launchBlock === "no-repos"
        ? "No repositories are configured in config/repos/, so there is nothing to point a run at."
        : launchBlock === "writer-busy"
          ? "A mutating run is in progress — one writer at a time keeps artifacts honest. Non-mutating commands (verify, regauntlet) can still be launched."
          : "";
    if (launchNote.textContent !== note) launchNote.textContent = note;
  }

  function paint(d) {
    data = d;
    lastSig = runsSignature(d.jobs);
    const jobs = d.jobs || [];
    applyLaunchState(d);

    const count = (s) => jobs.filter((j) => j.status === s).length;
    const running = count("running"), queued = count("queued");
    const ok = count("succeeded"), bad = count("failed");
    const stopped = count("cancelled");
    /* Five statuses exist; showing four made the tiles fail to add up to the
       run count beside them. Cancelled appears only when there is one, so an
       untouched console is not given a column of zeroes. */
    metricsHost.replaceChildren(metricRow(
      metric(running, "Running", { tone: running ? "accent" : "" }),
      metric(queued, "Queued"),
      metric(ok, "Succeeded", { tone: ok ? "ok" : "" }),
      metric(bad, "Failed", { tone: bad ? "fail" : "" }),
      ...(stopped ? [metric(stopped, "Cancelled", { tone: "warn" })] : [])));

    syncOptions(statusF, [...new Set(jobs.map((j) => j.status))].sort(), "Any status");
    syncOptions(kindF, [...new Set(jobs.map((j) => j.kind))].sort(), "All commands");

    const shown = runsFiltered(jobs);
    headHost.replaceChildren(sectionHeader("Runs", {
      /* the count names what is on screen, so a filter never looks like data loss */
      count: shown.length === jobs.length ? jobs.length : `${shown.length} of ${jobs.length}`,
      actions: [button("Refresh", {
        variant: "ghost", size: "sm", icon: "refresh",
        onClick: () => refresh().catch((err) => toast(err.message, false)),
      })],
    }));

    tableHost.replaceChildren(buildTable(shown, jobs.length));
  }

  /* Re-render the table from the data already in hand, without a fetch. */
  function repaintTable() { if (data) paint(data); }

  let pollDown = false;
  const pollBanner = el("div", {});
  function renderPollState() {
    pollBanner.replaceChildren(...(pollDown ? [errorState(
      "Lost contact with the console server",
      "The run list stopped updating, so any status below is the last one read. "
      + "Polling continues; this clears when the server answers again.",
      () => refresh().then(() => { pollDown = false; renderPollState(); })
        .catch(() => { /* still down; the poll keeps trying */ }))] : []));
  }

  async function refresh() {
    const d = await fetchJSON("/api/jobs");
    paint(d);
    return d;
  }

  /* --------------------------------------------------------- budget figures ---
     Configured ceilings beside measured spend. These two are NOT a ratio and
     get no progress bar: every ceiling in config/models.yaml is scoped to one
     run, while every `measured` figure is a cumulative sum over all the
     certificates and ledger rows on disk. Dividing one by the other would
     invent a relationship the API cannot support - and would read as "budget
     exhausted" the moment lifetime spend passed a single run's ceiling. Each
     figure is therefore labelled with its own scope and left alone.

     A missing number is an em dash, never a zero: `$0.00` is a measurement. */
  function paintBudgets(b) {
    const ceil = b.ceilings || {};
    const meas = b.measured || {};
    const usd = (v) => (typeof v === "number" ? `$${fmtNum(v)}` : null);
    const cap = usd(ceil.max_usd_per_bulk_run ?? ceil.max_usd_per_run);
    const calls = ceil.max_calls_per_run;
    const models = (b.target_models || [])
      .map((m) => (m && typeof m === "object" ? m.id : m)).filter(Boolean);

    budgetHost.replaceChildren(card(
      el("div", { class: "runs-budget" },
        el("p", { class: "runs-note runs-budget-note" },
          cap
            ? "Ceilings are enforced per run; the measured figures below are cumulative "
              + "across every artifact on disk. They are read side by side, not as a ratio."
            : "No dollar ceiling is set in config/models.yaml, so only the call ceiling is enforced."),
        defList([
          ["Dollar ceiling", cap ? `${cap} per bulk run` : null],
          ["Call ceiling", typeof calls === "number" ? `${calls} calls per run` : null],
          ["Warn per task", usd(ceil.warn_usd_per_task)],
          ["LLM spend, all certified tasks", usd(meas.llm_usd_certified)],
          ["Total spend, all certified tasks", usd(meas.total_usd_certified)],
          ["Ledger spend, all candidates", usd(meas.ledger_usd_all_candidates)],
          ["Completions cached", typeof meas.completions_cached === "number"
            ? `${meas.completions_cached} — replayable offline` : null],
          ["Target models", models.length
            ? el("span", { class: "mono" }, models.join("  ·  ")) : null],
          ["Cleanroom model", b.cleanroom_model
            ? el("span", { class: "mono" }, String(b.cleanroom_model)) : null],
        ]))));
  }

  async function loadBudgets() {
    try { paintBudgets(await fetchJSON("/api/budgets")); }
    catch (err) {
      budgetHost.replaceChildren(
        errorState("Budgets unavailable", err.message, () => loadBudgets()));
    }
  }

  /* ------------------------------------------------------------- assemble --- */
  root.replaceChildren(
    launchSurface,
    metricsHost,
    headHost,
    pollBanner,
    runsBar,
    tableHost,
    sectionHeader("Budget", {
      /* Accurate about provenance: the certified figures come from the
         certificates, the all-candidates figure from ledger.csv. */
      description: "Ceilings read from config/models.yaml; "
        + "spend measured from the certificates and the ledger.",
    }),
    budgetHost,
  );

  paint(data);

  if (budgetRes.status === "fulfilled") paintBudgets(budgetRes.value);
  else {
    budgetHost.replaceChildren(errorState("Budgets unavailable",
      budgetRes.reason && budgetRes.reason.message, () => loadBudgets()));
  }

  /* The kind decides whether the writer lock applies, so re-evaluate on change. */
  kindSel.select.addEventListener("change", () => applyLaunchState(data));

  /* Keep the fleet live. Repaint only on a real change of status so sorting
     and pagination survive; running durations settle when the run ends. */
  RUNS_LIST_TIMER = setInterval(async () => {
    if (!stillMounted()) { retire(); return; }
    try {
      const d = await fetchJSON("/api/jobs");
      /* The route may have changed while the request was in flight. */
      if (!stillMounted()) { retire(); return; }
      if (runsSignature(d.jobs) !== lastSig) paint(d);
      if (pollDown) { pollDown = false; renderPollState(); }
    } catch {
      /* Losing the server used to be invisible: the table simply froze and a
         finished run kept reading "Running". Say so instead. */
      if (!pollDown) { pollDown = true; renderPollState(); }
    }
  }, 3000);
};
