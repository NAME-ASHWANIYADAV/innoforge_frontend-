/* INNOFORGE console - Workspace page (the operational overview).
   Uses the shell (app.js) and the component system (components.js).
   Data contract: docs/CONSOLE_DATA.md - render only fields listed there.

   The page answers five questions, in this order: is the system healthy, what
   is happening right now, what needs attention, what happened recently, and
   where do I go next. Every number below is read from an API response; none is
   computed from an assumption about what the data "should" say. */
"use strict";

/* Which job kinds belong to which pipeline stage. The kind vocabulary is the
   contract's (intake|mine|forge|calibrate|gym|verify|regauntlet); a live job of
   one of these kinds is the only honest reason to paint a stage "active". */
const WS_STAGE_KINDS = {
  sourcing: ["intake", "mine"],
  conviction: ["forge"],
  validation: ["verify", "regauntlet", "gym"],
  certification: ["calibrate"],
};

/* A job status that is neither finished well nor still going needs a human.
   The contract lists queued|running|succeeded|failed|cancelled, but the job
   index also writes "interrupted" when the server died under a run - so this
   is an allow-list rather than a deny-list, and the raw status is always what
   gets rendered. */
const WS_LIVE_STATUS = ["running", "queued"];
const WS_FINE_STATUS = ["succeeded", "running", "queued"];

/* Resolve a fetch to {ok, data|error} so one unavailable region can render
   errorState() while the rest of the page still renders. /api/overview is
   deliberately NOT wrapped: the shell reads the console version from it, so a
   failure there is a page failure and the router should render it. */
function wsSoft(promise) {
  return promise.then((data) => ({ ok: true, data }), (error) => ({ ok: false, error }));
}
function wsErrText(r) { return (r.error && r.error.message) || String(r.error); }

/* A navigation control that looks like a ghost button but is a real link, so
   middle-click, keyboard and the status bar all behave. */
function wsLinkBtn(label, href, iconName) {
  return el("a", { class: "btn btn-ghost btn-sm", href },
    iconName ? icon(iconName) : null,
    el("span", { class: "btn-label" }, label));
}

/* newest terminal event first; epoch seconds, ended_at may be null */
function wsRecency(j) { return j.ended_at || j.started_at || 0; }

/* activityTimeline renders its `when` inside a <time> of its own, so an item
   must hand it text and not timeAgo()'s <time> node: a <time> nested in a
   <time> is invalid markup and the inner one loses its datetime. timeAgo still
   owns the formatting; only its text is taken. */
function wsWhen(value) { return timeAgo(value).textContent || "—"; }

VIEWS.home = async (root) => {
  const [ov, actR, jobsR, pipeR] = await Promise.all([
    fetchJSON("/api/overview"),
    wsSoft(fetchJSON("/api/activity")),
    wsSoft(fetchJSON("/api/jobs")),
    wsSoft(fetchJSON("/api/pipeline")),
  ]);

  /* The shell's rail footer and page footer read the version from here; the
     rest of the console depends on these two lines. */
  APP_VERSION = ov.version;
  const verEl = document.getElementById("railVer");
  if (verEl) verEl.textContent = `console v${ov.version}`;

  const retry = () => rerender();

  /* ---------------------------------------------------------- derivations --
     Each of these is a count of real rows, never a guess. */
  const queues = pipeR.ok ? (pipeR.data.queues || {}) : {};
  const certQ = queues.certified || [];
  const candQ = queues.candidates || [];
  const rejQ = queues.rejected || [];
  const cleanCount = certQ.filter((t) => t.gates_clean).length;

  const jobs = jobsR.ok ? (jobsR.data.jobs || []) : [];
  const live = jobs.filter((j) => WS_LIVE_STATUS.includes(j.status));
  const queued = live.filter((j) => j.status === "queued").length;
  const terminal = jobs
    .filter((j) => !WS_LIVE_STATUS.includes(j.status))
    .sort((a, b) => wsRecency(b) - wsRecency(a));
  const troubled = terminal.filter((j) => !WS_FINE_STATUS.includes(j.status));

  const recent = ov.recent || [];
  const recentRejected = recent.filter((r) => r.accepted !== "1").length;
  /* overview.certified and the pipeline queue are the same set from two
     endpoints; union them so task links survive a pipeline fetch failure. */
  const certifiedIds = new Set([
    ...(ov.certified || []).map((t) => t.id),
    ...certQ.map((t) => t.id),
  ]);

  /* ------------------------------------------------------- 1. is it healthy --
     Derived only from live jobs, the most recent run, and whether the latest
     ledger rows carry rejections. Nothing is wrong unless the data says so. */
  function healthRegion() {
    if (!jobsR.ok) {
      return errorState("Run state unavailable", wsErrText(jobsR), retry);
    }
    const leadJob = live.length ? null : terminal[0] || null;
    let lead;
    if (live.length) {
      lead = { key: "running", text: live.length === 1
        ? `${live[0].kind} running` : `${live.length} runs in flight` };
    } else if (!leadJob) {
      lead = { key: "pending", text: "Factory idle - no run on record" };
    } else if (leadJob.status === "succeeded") {
      lead = { key: "healthy", text: `Factory idle - last run (${leadJob.kind}) succeeded` };
    } else {
      lead = { key: leadJob.status === "cancelled" ? "cancelled" : "failed",
               text: `Last run (${leadJob.kind}) ${leadJob.status}` };
    }

    const fact = (key, text, when, href) => el("a", { class: "ws-fact", href },
      statusIndicator(key, text), when || null);

    const facts = [];
    if (live.length) {
      facts.push(fact("running",
        queued ? `${live.length} live, ${queued} queued` : `${live.length} live`,
        null, "#/runs"));
    }
    if (jobsR.data.writer_busy) {
      facts.push(fact("processing", "Writer busy", null, "#/runs"));
    }
    /* the most recent bad run, unless the headline already named it */
    const bad = troubled[0];
    if (bad && (!leadJob || leadJob.id !== bad.id)) {
      const rc = bad.returncode === null || bad.returncode === undefined
        ? "" : ` (exit ${bad.returncode})`;
      facts.push(fact(bad.status === "cancelled" ? "cancelled" : "failed",
        `Last failure: ${bad.kind} ${bad.status}${rc}`,
        timeAgo(wsRecency(bad)), "#/runs"));
    }
    if (recent.length) {
      facts.push(fact(recentRejected ? "warning" : "clean",
        recentRejected
          ? `${recentRejected} of the last ${recent.length} ledger rows rejected`
          : `Last ${recent.length} ledger rows all accepted`,
        null, "#/ledger"));
    }

    return el("div", { class: "ws-health" },
      statusBadge(lead.key, lead.text),
      facts.length ? el("div", { class: "ws-facts" }, facts) : null,
      el("a", { class: "ws-health-end", href: "#/runs" }, "Open runs"));
  }

  /* ------------------------------------------------------------ 2. metrics --
     A metric whose source endpoint failed is omitted rather than shown as a
     zero nobody measured. A zero that WAS measured (an empty queue) stays. */
  const metrics = [];
  /* Every KPI counts DISTINCT CANDIDATES from the pipeline queues, which are
     disjoint. They deliberately do NOT count ledger rows: the ledger records
     one row per conviction attempt, so a candidate can own several and the
     two quantities differ (35 rows against 19 candidates today). Mixing the
     units is how "Rejected" came to read 5 here and 8 on the Ledger. Each
     metric names its unit in `sub` and its source in `hint`. */
  if (pipeR.ok) {
    const distinct = certQ.length + candQ.length + rejQ.length;
    metrics.push(metric(distinct, "Candidates", {
      sub: "distinct, all queues", href: "#/pipeline",
      hint: "pipeline queues: certified + candidates + rejected",
    }));
    metrics.push(metric(certQ.length, "Certified", {
      tone: certQ.length ? "ok" : "", href: "#/pipeline",
      sub: `${cleanCount} cleared every gate`, hint: "pipeline queue: certified",
    }));
    metrics.push(metric(rejQ.length, "Rejected", {
      tone: rejQ.length ? "fail" : "", href: "#/pipeline",
      sub: `candidates · ${new Set(rejQ.map((r) => r.reason).filter(Boolean)).size} reason codes`,
      hint: "pipeline queue: rejected. The Ledger counts rejection EVENTS, which is a larger number.",
    }));
  }
  if (jobsR.ok) {
    metrics.push(metric(live.length, "Running", {
      tone: live.length ? "accent" : "", href: "#/runs",
      sub: queued ? `${queued} queued` : null, hint: "live jobs from /api/jobs",
    }));
  }

  /* ----------------------------------------------------------- 3. pipeline --
     Four stages, each labelled with where its number comes from so the count
     can be checked against the endpoint that produced it. */
  function stagesRegion() {
    if (!pipeR.ok) {
      return errorState("Pipeline queues unavailable", wsErrText(pipeR), retry);
    }
    const liveKinds = new Set(live.map((j) => j.kind));
    const stateOf = (key, count) =>
      WS_STAGE_KINDS[key].some((k) => liveKinds.has(k)) ? "active"
        : count > 0 ? "done" : "idle";
    /* The same four stages, the same words and the same arithmetic as the
       Pipeline page - one funnel described twice in two vocabularies was its
       own kind of wrong answer. Verified + Certified = Convicted, and
       Convicted + rejected = Sourced, so the strip can be checked by eye. */
    const stages = [
      { key: "sourcing", label: "Sourced", count: certQ.length + candQ.length + rejQ.length,
        note: "every candidate produced" },
      { key: "conviction", label: "Convicted", count: certQ.length + candQ.length,
        note: "survived conviction" },
      { key: "validation", label: "Verified", count: candQ.length,
        note: "awaiting forge" },
      { key: "certification", label: "Certified", count: certQ.length,
        note: "certificate written" },
    ].map((s) => Object.assign({}, s, { state: stateOf(s.key, s.count) }));
    return pipelineStages(stages, {
      compact: true,
      onSelect: () => { location.hash = "#/pipeline"; },
    });
  }

  /* ------------------------------------------------------ 3b. what certified --
     The certificates themselves, which is what the factory is for. Columns are
     exactly overview.certified's fields; nothing is derived and nothing is
     filled in where the certificate is silent (a null band says "not
     calibrated", a null mutation rate renders as an em dash). */
  const certifiedTable = dataTable({
    dense: true,
    caption: "Certified tasks, with the calibration and oracle figures the certificate records.",
    rows: ov.certified || [],
    rowId: (t) => t.id,
    sort: { key: "created_at", dir: -1 },
    onRowClick: (t) => { location.hash = `#/task/${t.id}`; },
    columns: [
      { key: "id", label: "Task", width: "30%",
        render: (t) => idCell(t.id, `#/task/${t.id}`) },
      { key: "engine", label: "Engine" },
      { key: "band", label: "Difficulty band",
        /* dataTable sorts numerically when every cell parses as a number, and
           parseFloat("0-32%") is 0 - so sort on the band's own lower bound
           rather than on a string compare that would collapse to zero. An
           uncalibrated certificate sorts below every band. */
        sort: (t) => (t.band && !isNaN(parseFloat(t.band)) ? parseFloat(t.band) : -1),
        render: (t) => (t.band
          ? statusBadge(t.band, t.band, { mono: true })
          : statusBadge("warning", "not calibrated")) },
      { key: "p2p", label: "Regression tests", align: "right" },
      { key: "mutation_rate", label: "Mutation rate", align: "right",
        sort: (t) => (t.mutation_rate === null || t.mutation_rate === undefined
          ? -1 : t.mutation_rate),
        /* fixed to 3 places so a rate of exactly 1.0 lines up with 0.778
           instead of collapsing to a bare "1" in a column of decimals */
        render: (t) => (t.mutation_rate === null || t.mutation_rate === undefined
          ? el("span", { class: "faint" }, "—") : fmtNum(t.mutation_rate, 3)) },
      { key: "created_at", label: "Certified", align: "right",
        sort: (t) => Date.parse(String(t.created_at || "").replace(" ", "T")) || 0,
        render: (t) => timeAgo(t.created_at) },
    ],
    empty: emptyState({
      title: "No task has been certified yet",
      why: "No certificate has been written to graderside/, so there is nothing to hand a grader.",
      next: "Forge a convicted candidate to write the first certificate.",
      icon: "seal",
      action: cmdRow(`gauntlet forge --repo ${
        (ov.repos && ov.repos[0] && ov.repos[0].path) || "config/repos/<repo>.repo.yaml"
      } --task <id>`),
    }),
  });

  /* ------------------------------------------------- 5. what needs attention --
     Bad runs, certificates that did not clear every gate, and certificates
     with no calibration band. */
  const attention = [];
  const ATTN_MAX = 10;
  /* a certificate that did not clear a gate outranks an old run failure, and a
     missing calibration band is the mildest of the three */
  for (const t of certQ.filter((c) => c.gates_clean === false)) {
    attention.push({
      when: wsWhen(t.created_at),
      title: el("span", {}, el("span", { class: "ws-mono" }, t.id),
        " did not clear every gate"),
      detail: (t.reasons || []).join(", ") || null,
      tone: "rejected",
      href: `#/task/${t.id}`,
    });
  }
  for (const j of troubled) {
    /* a job records no repo or task field; the only honest source is its argv */
    const { repo, task } = parseCmd(j.cmd);
    const detail = [
      j.returncode === null || j.returncode === undefined ? null : `exit ${j.returncode}`,
      repo ? `repo ${repo}` : null,
      task ? `task ${task}` : null,
    ].filter(Boolean).join("  ·  ");
    attention.push({
      when: wsWhen(wsRecency(j)),
      title: `${j.kind} ${j.status}`,
      detail: detail || null,
      tone: j.status === "cancelled" ? "cancelled" : "failed",
      href: "#/runs",
    });
  }
  for (const t of certQ.filter((c) => c.gates_clean !== false && !c.band)) {
    attention.push({
      when: wsWhen(t.created_at),
      title: el("span", {}, el("span", { class: "ws-mono" }, t.id),
        " has no calibration band"),
      detail: "the certificate carries no calibration record",
      tone: "warning",
      href: `#/task/${t.id}`,
    });
  }

  /* An empty attention list is only good news when both of the endpoints that
     feed it answered. With one missing, the absence of findings means "not
     checked" - saying "nothing needs attention" there would be a claim the
     page cannot support. */
  function attentionEmpty() {
    const missing = [!jobsR.ok ? "/api/jobs" : null, !pipeR.ok ? "/api/pipeline" : null]
      .filter(Boolean);
    if (missing.length) {
      return emptyState({
        title: "Nothing found, and nothing checked",
        why: `${missing.join(" and ")} did not answer, so failed runs and certificates with an open gate could not be read.`,
        next: "Retry the region above, or open Runs and Pipeline directly.",
        icon: "alert-triangle",
      });
    }
    return emptyState({
      title: "Nothing needs attention",
      why: "Every run on record finished well, and every certificate cleared its gates and carries a calibration band.",
      next: "Forge another candidate, or follow a live run on the Runs page.",
      icon: "check-check",
    });
  }

  /* ------------------------------------------------- 4a. 60-day conviction strip */
  function sparkRegion() {
    if (!actR.ok) {
      return errorState("Activity history unavailable", wsErrText(actR), retry);
    }
    const byDay = actR.data.days || {};
    const series = [];
    const today = new Date();
    for (let i = 59; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      series.push([key, byDay[key] || 0]);
    }
    const peak = Math.max(0, ...series.map(([, c]) => c));
    const total = series.reduce((n, [, c]) => n + c, 0);
    const scale = Math.max(1, peak);   /* never divide by zero; 0 stays 0 */
    return el("div", {},
      el("div", { class: "ws-spark", role: "img",
        "aria-label": `Convictions per day over the last 60 days: ${total} in total` },
        series.map(([day, c]) => withTooltip(
          el("span", {
            class: `ws-spark-day${c ? "" : " is-zero"}`,
            style: `--h:${c ? Math.round((c / scale) * 100) : 0}`,
          }),
          `${day} · ${c} conviction${c === 1 ? "" : "s"}`))),
      el("div", { class: "ws-spark-cap" },
        el("span", {}, "60 days ago"),
        el("span", { class: "ws-spark-sum" }, total
          ? `${total} conviction${total === 1 ? "" : "s"} · peak ${peak}/day`
          : "no convictions in this window"),
        el("span", {}, "today")));
  }

  /* ----------------------------------------------- 4b. recent ledger rows --
     Summary in the table, the whole row in a drawer. The ledger is the thing
     being audited, so the drawer shows its columns verbatim. */
  function openRow(r) {
    const id = r.candidate_id;
    const isCertified = certifiedIds.has(id);
    let drawer = null;
    const actions = [];
    if (isCertified) {
      actions.push(button("Open certificate", {
        variant: "primary", size: "sm", icon: "seal",
        onClick: () => { drawer && drawer.close(); location.hash = `#/task/${id}`; },
      }));
    }
    actions.push(button("Open ledger", {
      variant: "secondary", size: "sm", icon: "book-open",
      onClick: () => { drawer && drawer.close(); location.hash = "#/ledger"; },
    }));
    drawer = detailDrawer({
      title: id || "(no candidate id)",
      subtitle: "Ledger row",
      badge: r.accepted === "1"
        ? statusBadge("accepted")
        : statusBadge("rejected", r.reason_code || "rejected", { mono: true }),
      body: defList([
        ["Repository", r.repo],
        ["Engine", r.engine],
        ["Stage died", r.stage_died],
        ["Reason code", r.reason_code],
        ["Accepted", r.accepted],
        ["Nearest duplicate", r.nearest_dup],
        ["Cost (USD)", r.cost_usd],
        ["Wall seconds", r.wall_seconds],
        ["Recorded", r.created_at],
      ], { mono: true }),
      actions,
    });
  }

  const recentTable = dataTable({
    dense: true,
    /* a caption is the table's accessible name - and dataTable appends a bare
       null when it is omitted, which the DOM turns into a "null" text node */
    caption: "Candidate outcomes exactly as the ledger recorded them.",
    rows: recent,
    rowId: (r) => r.candidate_id,
    onRowClick: openRow,
    columns: [
      { key: "candidate_id", label: "Candidate", width: "28%",
        render: (r) => idCell(r.candidate_id,
          certifiedIds.has(r.candidate_id) ? `#/task/${r.candidate_id}` : undefined) },
      { key: "repo", label: "Repository", mono: true },
      { key: "engine", label: "Engine" },
      { key: "accepted", label: "Outcome",
        sort: (r) => (r.accepted === "1" ? 1 : 0),
        render: (r) => (r.accepted === "1"
          ? statusBadge("accepted")
          : statusBadge("rejected", r.reason_code || "rejected", { mono: true })) },
      { key: "created_at", label: "When", align: "right",
        sort: (r) => Date.parse(String(r.created_at || "").replace(" ", "T")) || 0,
        render: (r) => timeAgo(r.created_at) },
    ],
    empty: emptyState({
      title: "The ledger has no rows yet",
      why: "Nothing has been mined or forged in this workspace, so there is no conviction to show.",
      next: "Mine a repository to record the first candidate.",
      icon: "database",
      action: cmdRow(`gauntlet mine --repo ${
        (ov.repos && ov.repos[0] && ov.repos[0].path) || "config/repos/<repo>.repo.yaml"
      } --yield-mode`),
    }),
  });

  /* -------------------------------------------- 6. where do I go next -------
     The configured repositories, with their standing derived from the queues
     by task-id prefix - the same rule /api/repo/<name> uses. */
  const repoRows = (ov.repos || []).map((r) => ({
    name: r.name,
    path: r.path,
    certified: certQ.filter((t) => String(t.id).startsWith(`${r.name}-`)).length,
    candidates: candQ.filter((c) => String(c.id).startsWith(`${r.name}-`)).length,
    rejected: rejQ.filter((c) => (c.repo
      ? c.repo === r.name : String(c.id).startsWith(`${r.name}-`))).length,
  }));
  const repoTable = dataTable({
    dense: true,
    caption: "Configured repositories and their standing in the queues.",
    rows: repoRows,
    rowId: (r) => r.name,
    onRowClick: (r) => { location.hash = `#/repos/${r.name}`; },
    sort: pipeR.ok ? { key: "certified", dir: -1 } : null,
    columns: [
      { key: "name", label: "Repository",
        render: (r) => el("a", { href: `#/repos/${r.name}` }, r.name) },
      /* the per-repo standing is a pipeline-queue fact; without that endpoint
         the columns would be zeros nobody measured, so they are dropped */
      pipeR.ok ? { key: "certified", label: "Certified", align: "right" } : null,
      pipeR.ok ? { key: "candidates", label: "Candidates", align: "right" } : null,
      pipeR.ok ? { key: "rejected", label: "Rejected", align: "right" } : null,
      { key: "path", label: "Descriptor", mono: true },
    ].filter(Boolean),
    empty: emptyState({
      title: "No repositories configured",
      why: "/api/overview returned an empty repository list, so there is nothing to mine or forge.",
      next: "Add a descriptor under config/repos/ and reload the console.",
      icon: "package",
    }),
  });

  /* --------------------------------------------------------------- render --
     replaceChildren() stringifies a null instead of skipping it the way el()
     does, so the optional regions are filtered out before they are spread. */
  const regions = [
    healthRegion(),
    metrics.length ? metricRow(metrics) : null,

    sectionHeader("Pipeline", {
      description: "Where candidates stand, and which endpoint each count comes from.",
      actions: [wsLinkBtn("Open pipeline", "#/pipeline", "git-branch")],
    }),
    stagesRegion(),

    sectionHeader("Certified tasks", {
      count: (ov.certified || []).length,
      description: "Every certificate on disk, with its calibration band and the regression tests its oracle kept green.",
    }),
    certifiedTable,

    sectionHeader("Needs attention", {
      count: attention.length,
      description: "Runs that did not finish well, and certificates with an open question.",
      actions: [wsLinkBtn("All runs", "#/runs", "terminal")],
    }),
    attention.length ? activityTimeline(attention, { max: ATTN_MAX }) : attentionEmpty(),
    attention.length > ATTN_MAX
      ? el("p", { class: "ws-more" },
          `${attention.length - ATTN_MAX} further items are listed on the Runs and Pipeline pages.`)
      : null,

    sectionHeader("Recent activity", {
      count: recent.length,
      description: "Convictions per day, then the newest ledger rows. Discards by reason code live on the Ledger page.",
      actions: [wsLinkBtn("Whole ledger", "#/ledger", "book-open")],
    }),
    sparkRegion(),
    recentTable,

    sectionHeader("Repositories", {
      count: (ov.repos || []).length,
      description: "Where work starts. Mining and forging are launched from Runs.",
      actions: [wsLinkBtn("Mine or forge", "#/runs", "play"),
                wsLinkBtn("All repositories", "#/repos", "package")],
    }),
    repoTable,
  ];
  root.replaceChildren(...regions.filter(Boolean));
};
