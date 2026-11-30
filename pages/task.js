/* INNOFORGE console - Task detail: the certificate.
   ----------------------------------------------------------------------------
   This is the product's centrepiece, so it is also the strictest page: every
   number on screen is read from an API response, never computed from a guess
   and never filled in with a placeholder. Fields come from the contract in
   docs/CONSOLE_DATA.md, the certificate schema it exposes (gauntlet/schemas.py)
   and - for /file - the `kind` the endpoint really returns.

   Built from components.js on top of the shell in app.js. Every helper lives
   inside the view: pages share one global scope, so a top-level `fmtValue` here
   would collide with another page's.                                          */
"use strict";

VIEWS.task = async (root, taskId) => {
  /* The one top-level fetch. Letting it throw is deliberate: without a
     certificate there is no page, and the router renders the failure. */
  const d = await fetchJSON(`/api/task/${taskId}`);
  const cert = d.certificate;
  const certified = d.verdict === "CERTIFIED";

  /* Evidence and History read the SAME artifact bundle, so they share one
     request. The cache is cleared on failure, so errorState's retry refetches
     instead of replaying the rejection. */
  let evidenceReq = null;
  function evidence() {
    if (!evidenceReq) {
      evidenceReq = fetchJSON(`/api/task/${d.id}/evidence`)
        .catch((err) => { evidenceReq = null; throw err; });
    }
    return evidenceReq;
  }

  /* ------------------------------------------------------------- helpers --- */
  const mono = (text) => el("span", { class: "tk-mono" }, String(text));
  /* a badge that states a fact without claiming a verdict colour */
  const neutral = (text) => statusBadge("", text);
  const passFail = (ok, yes, no) =>
    statusBadge(ok ? "passed" : "failed", ok ? yes : no);
  const faint = (text) => el("span", { class: "faint" }, text);

  /* replaceChildren() is the native DOM call: it stringifies null and rejects
     arrays. Regions are assembled as nested arrays with conditional members,
     so everything goes through here first. */
  const paint = (host, ...kids) =>
    host.replaceChildren(...kids.flat(4).filter(Boolean));

  /* Every table on this page goes through one seam, so a future component
     option can be applied in one place. dataTable already guards its own
     caption, so there is nothing to clean up here. */
  const table = (opts) => dataTable(opts);

  /* A 64-char digest cannot sit in a table cell, but it must stay copyable:
     show the head, tooltip the whole thing, copy the whole thing. */
  function digestCell(value) {
    const full = String(value);
    return el("span", { class: "id-cell" },
      withTooltip(el("span", { class: "id-text" }, full.slice(0, 12) + "…"), full),
      iconButton("copy", `Copy ${full}`, {
        size: "sm", variant: "quiet",
        onClick: async (e) => {
          e.stopPropagation();
          try { await navigator.clipboard.writeText(full); toast("Copied digest"); }
          catch { toast("Clipboard blocked by the browser", false); }
        },
      }));
  }

  /* Render an arbitrary artifact value (probe details, witness details) without
     inventing structure for it. */
  function fmtValue(v) {
    if (v === null || v === undefined || v === "") return faint("—");
    if (typeof v === "boolean") return passFail(v, "yes", "no");
    if (Array.isArray(v)) {
      return v.length
        ? el("div", { class: "tk-list" }, v.map((x) => mono(x)))
        : faint("none");
    }
    if (typeof v === "object") return mono(JSON.stringify(v));
    return String(v);
  }
  const pairsOf = (obj) => Object.entries(obj || {}).map(([k, v]) => [k, fmtValue(v)]);

  /* ====================================================== verdict + stages ==
     The stamp belongs to the page header, which the shell owns. */
  const stamp = el("div", { class: `stamp ${certified ? "" : "rejected"}` },
    d.verdict,
    el("small", {}, certified
      ? "every number execution-produced"
      : d.reasons.join(", ")));

  /* The stage strip: `state` only ever says what the certificate recorded. */
  const stages = pipelineStages(d.stages.map((s) => ({
    key: s.label,
    label: s.label,
    state: s.state === "done" ? "done" : "idle",
    note: s.state === "done" ? "evidence recorded" : "not in this run",
  })), { compact: true });

  /* ============================================================ CERTIFICATE ==
     The verdict surface: the equation, the headline numbers, the gate
     checklist, calibration, provenance and the replay command.               */
  function certificateTab() {
    /* --- the verdict equation ---------------------------------------------
       Each conjunct lights only when every gate inside it passed. The groups
       cover the whole gate table, so a rejection always darkens a term -
       an equation that omitted a gate could read "all lit" on a REJECTED
       task, which on a verifiability page is a lie. */
    const groups = [
      ["oracle", ["oracle_runs"]],
      ["floor", ["noop_floor", "stub_bot", "p2p_floor"]],
      ["spec", ["spec_leakage", "spec_alignment"]],
      ["gym", ["gym_probes"]],
      ["mutation", ["mutation_kill"]],
      ["determinism", ["determinism"]],
      ["timing", ["timing_fairness"]],
      ["calibration", ["calibration_band"]],
      ["harbor", ["harbor_matrix"]],
      ["provenance", ["manual_interventions"]],
    ];
    const byName = Object.fromEntries(d.gates.map((g) => [g.name, g]));
    const terms = [];
    for (const [label, names] of groups) {
      const present = names.filter((n) => byName[n]);
      if (!present.length) continue;           // gate absent: no term, no guess
      const lit = present.every((n) => byName[n].passed);
      if (terms.length) terms.push(el("span", { class: "op" }, "∧"));
      terms.push(el("span", { class: `term ${lit ? "lit" : "dark"}` }, label));
    }
    const equation = el("div", { class: "equation" },
      el("span", { class: "eq-k" }, "verdict ="), ...terms);

    /* --- headline numbers ------------------------------------------------- */
    const m = cert.mutation, det = cert.determinism, t = cert.timing;
    const metrics = metricRow(
      m ? metric(`${m.killed}/${m.nonequiv}`, "Mutants killed",
        { sub: `${m.denominator_method} denominator`,
          hint: `kill rate ${fmtNum(m.rate)}` }) : null,
      det ? metric(`${det.runs - det.failures}/${det.runs}`, "Reruns green",
        { tone: det.failures ? "fail" : "ok",
          sub: `flake bound ≤ ${det.flake_bound_95}`,
          hint: `${det.profile} profile, jitter: ${(det.jitter || []).join(", ")}` }) : null,
      t ? metric(`${t.suite_wall_s}s`, "Suite wall clock",
        { sub: `p95 test ${t.slowest_test_p95_s}s` }) : null,
      metric(cert.oracle.p2p_count, "Regression guards",
        { sub: "tests guarding the feature" }));

    /* --- the gate checklist ----------------------------------------------- */
    /* one shared implementation with the Pipeline drawer - the two had
       drifted into different column words for the same fields */
    const gateBlock = el("div", { class: "tk-gate-table" }, gateTable(d.gates));

    /* --- calibration ------------------------------------------------------ */
    const cal = cert.calibration;
    const calibration = [];
    calibration.push(sectionHeader("Calibration", {
      level: "h3",
      description: "Difficulty measured from live rollouts, graded in a pristine environment.",
    }));
    if (!cal) {
      calibration.push(emptyState({
        title: "Not calibrated in this run",
        why: "No calibration block was written, so this task has no measured difficulty band.",
        next: "Launch calibration from the Runs page, or replay it offline:",
        action: cmdRow(`gauntlet calibrate --repo config/repos/<repo>.repo.yaml --task ${d.id}`),
        icon: "activity",
      }));
    } else {
      calibration.push(defList([
        ["Difficulty band", cal.band ? mono(cal.band) : faint("not banded")],
      ]));

      /* The band meter. The scale and the 2-70% buyer window are fixed design
         and live in task.css; only the measured bar is data, so only it carries
         an inline position - as two custom properties the stylesheet reads. */
      const band = /^(\d+)\s*-\s*(\d+)/.exec(cal.band || "");
      if (band) {
        const lo = +band[1], hi = +band[2];
        calibration.push(el("div", {},
          el("div", { class: "band-range tk-band" },
            el("span", { class: "tick tk-tick-min" }, "0"),
            el("span", { class: "tick tk-tick-lo" }, "2"),
            el("span", { class: "tick tk-tick-hi" }, "70"),
            el("span", { class: "tick tk-tick-max" }, "100%"),
            el("div", { class: "window" }),
            el("div", { class: "measured",
              style: `--tk-band-lo:${lo}%;--tk-band-w:${Math.max(1.5, hi - lo)}%` })),
          el("p", { class: "band-cap" },
            `Measured ${lo}–${hi}% against the 2–70% buyer window (dashed).`)));
      }

      const perModel = Object.entries(cal.per_model || {})
        .map(([model, r]) => ({ model, ...r }));
      calibration.push(table({
        dense: true,
        caption: "Rollouts are effective n: byte-identical temp-0 replicates collapsed.",
        columns: [
          { key: "model", label: "Model", mono: true },
          /* passes over effective n in one cell: model ids are long and this
             column pair never reads apart */
          { key: "passes", label: "Passes", align: "right", mono: true,
            render: (r) => `${r.passes}/${r.effective_n}` },
          { key: "rate", label: "Pass rate", align: "right",
            sort: (r) => (r.effective_n ? r.passes / r.effective_n : -1),
            render: (r) => (r.effective_n
              ? `${Math.round((100 * r.passes) / r.effective_n)}%`
              : faint("—")) },
        ],
        rows: perModel,
        rowId: (r) => r.model,
        empty: emptyState({
          title: "No per-model results",
          why: "The calibration block records a band but no per-model pass counts.",
          next: "Re-run calibration to write the per-model breakdown.",
          icon: "activity",
        }),
      }));

      const reviews = cal.rollout_reviews || [];
      calibration.push(reviews.length
        ? disclosure("Rollouts flagged for review", table({
            dense: true,
            columns: [
              { key: "run_id", label: "Run", mono: true,
                render: (r) => idCell(r.run_id) },
              { key: "model", label: "Model", mono: true },
              { key: "verdict", label: "Verdict",
                render: (r) => statusBadge(
                  r.verdict === "true_pass" || r.verdict === "true_fail"
                    ? "clean" : "warning", r.verdict, { mono: true }) },
              { key: "why", label: "Why", sort: false,
                render: (r) => (r.why ? r.why : faint("—")) },
              { key: "action_taken", label: "Action", sort: false,
                render: (r) => (r.action_taken ? r.action_taken : faint("—")) },
            ],
            rows: reviews,
            rowId: (r) => r.run_id,
          }), { count: reviews.length })
        /* An empty list means no rollout was flagged, not that each one was
           reviewed and cleared: the certificate records only the flags. */
        : el("p", { class: "band-cap" },
            "No rollout was flagged for review in this run."));

      /* Contamination and solvability probes, when the run measured them.
         Only rows the certificate actually carries are rendered. */
      const probeRows = [
        cal.path_recall !== null && cal.path_recall !== undefined
          && ["Path recall", fmtNum(cal.path_recall)],
        cal.in_repo_recall !== null && cal.in_repo_recall !== undefined
          && ["In-repo recall", fmtNum(cal.in_repo_recall)],
        cal.gold_similarity_max !== null && cal.gold_similarity_max !== undefined
          && ["Gold similarity (max)", fmtNum(cal.gold_similarity_max)],
        cal.three_solution_order
          && ["Three-solution order", mono((cal.three_solution_order).join(" < "))],
      ].filter(Boolean);
      if (probeRows.length) {
        calibration.push(disclosure("Regurgitation and ordering probes",
          defList(probeRows), { count: probeRows.length }));
      }
    }

    /* --- provenance ------------------------------------------------------- */
    const p = cert.provenance;
    const provenance = [
      sectionHeader("Provenance", {
        level: "h3",
        description: "What was built, from which commit, and in which image.",
      }),
      defList([
        ["Repository commit", idCell(p.repo_sha)],
        ["Container image", p.image_digest ? digestCell(p.image_digest) : faint("local venv")],
        ["Feature merged", p.feature_last_commit_date
          ? fmtWhen(p.feature_last_commit_date) : faint("—")],
        ["Canary string", passFail(p.canary_guid_present, "embedded", "missing")],
        ["Manual interventions", mono(p.manual_interventions)],
        cert.cost && ["Recorded cost",
          `$${Number(cert.cost.total_usd).toFixed(4)} total · $${Number(cert.cost.llm_usd).toFixed(4)} LLM`],
        ["Schema version", mono(cert.schema_version)],
        ["Signature", cert.signature
          ? digestCell(cert.signature) : faint("unsigned (optional)")],
      ]),
    ];

    const manifest = Object.entries(cert.sha256_manifest || {})
      .map(([path, sha]) => ({ path, sha }));
    if (manifest.length) {
      provenance.push(disclosure("File manifest", table({
        dense: true,
        caption: "The hashes `make regauntlet` replays offline.",
        columns: [
          { key: "path", label: "File", mono: true },
          { key: "sha", label: "SHA-256", render: (r) => digestCell(r.sha) },
        ],
        rows: manifest,
        rowId: (r) => r.path,
        pageSize: 10,
      }), { count: manifest.length }));
    }

    const cutoff = Object.entries(p.post_cutoff || {});
    if (cutoff.length) {
      provenance.push(disclosure("Model cutoff checks", defList(
        cutoff.map(([model, after]) => [model, statusBadge(
          after ? "clean" : "warning",
          after ? "merged after cutoff" : "merged before cutoff")])),
        { count: cutoff.length }));
    }

    if (cert.witness) {
      const w = cert.witness;
      provenance.push(disclosure("Solvability witnesses", defList([
        ["Alternative solution", w.alternative_solution_passed === null
          || w.alternative_solution_passed === undefined
          ? faint("not run") : passFail(w.alternative_solution_passed, "passed", "failed")],
        ["Refactor witness", w.refactor_witness_passed === null
          || w.refactor_witness_passed === undefined
          ? faint("not run") : passFail(w.refactor_witness_passed, "passed", "failed")],
        ...pairsOf(w.details),
      ])));
    }

    /* --- replay ----------------------------------------------------------- */
    const replay = [
      sectionHeader("Replay", {
        level: "h3",
        description: "Re-derive this certificate from the committed artifacts.",
        actions: [
          button("Verify manifest", {
            variant: "primary", size: "sm", icon: "play",
            onClick: () => launchAndGo("regauntlet", { task: d.id }),
          }),
          cert.calibration ? button("Replay calibration offline", {
            variant: "secondary", size: "sm", icon: "refresh",
            onClick: () => launchAndGo("calibrate",
              { repo: repoOf(d.id), task: d.id, replay: true }),
          }) : null,
        ].filter(Boolean),
      }),
      cmdRow(d.replay_cmd || `gauntlet regauntlet --task ${d.id}`),
    ];

    return [
      equation,
      metrics,
      sectionHeader("Gate checklist", {
        count: d.gates.length,
        description: "Every gate the verdict conjoins, measured value beside its threshold.",
      }),
      gateBlock,
      el("div", { class: "split" },
        el("div", { class: "stack" }, calibration),
        el("div", { class: "stack" }, provenance)),
      ...replay,
    ];
  }

  /* =============================================================== EVIDENCE ==
     The raw artifacts behind each number on the certificate.                 */
  async function evidenceTab(host) {
    host.replaceChildren(loadingSkeleton({ rows: 6 }));
    let ev;
    try {
      ev = await evidence();
    } catch (err) {
      host.replaceChildren(errorState("Evidence could not be read",
        err.message, () => evidenceTab(host)));
      return;
    }

    /* --- shortcut probes (the grading-integrity gym) ---------------------- */
    const probes = ev.probes || [];
    const probeBlock = probes.length
      ? table({
          dense: true,
          caption: "Click a probe for the raw adversary record.",
          columns: [
            { key: "name", label: "Probe", mono: true },
            { key: "caught", label: "Outcome",
              sort: (r) => (r.caught ? 1 : 0),
              render: (r) => passFail(r.caught, "caught", "missed") },
            { key: "gate", label: "Neutralised by", mono: true,
              render: (r) => (r.gate ? r.gate : faint("—")) },
            { key: "details", label: "Evidence", sort: false,
              render: (r) => faint(`${Object.keys(r.details || {}).length} fields`) },
          ],
          rows: probes,
          rowId: (r) => r.name,
          onRowClick: (r) => detailDrawer({
            title: r.name,
            subtitle: "Shortcut probe",
            badge: passFail(r.caught, "caught", "missed"),
            body: [
              defList([["Neutralised by", r.gate ? mono(r.gate) : faint("—")]]),
              Object.keys(r.details || {}).length
                ? defList(pairsOf(r.details))
                : emptyState({
                    title: "No probe details recorded",
                    why: "The gym wrote a verdict for this adversary but no detail payload.",
                    next: "Re-run the gym to capture the full record.",
                    icon: "shield",
                  }),
            ],
          }),
        })
      : emptyState({
          title: "No probe run recorded",
          why: "The grading-integrity gym has not run for this task, so there is no adversary evidence.",
          next: "Run the gym:",
          action: cmdRow(`gauntlet gym --repo config/repos/<repo>.repo.yaml --task ${d.id}`),
          icon: "shield",
        });

    /* --- mutation audit ---------------------------------------------------
       `survivors` is exactly the set of mutants that compiled and that no F2P
       test failed on; the artifact records no audit of them and the kill
       denominator (`nonequiv`) counts them, so the row says only "survived". */
    const survivors = ev.mutation ? (ev.mutation.survivors || []) : [];
    const perMutant = ev.mutation ? (ev.mutation.per_mutant || []) : [];
    const mutationBlock = ev.mutation
      ? [
          perMutant.length ? table({
            dense: true,
            columns: [
              { key: "id", label: "Mutant", mono: true },
              { key: "fn", label: "Function", mono: true },
              { key: "op", label: "Operator", mono: true },
              { key: "outcome", label: "Outcome",
                sort: (r) => (r.killed ? 0 : r.compiled === false ? 1 : 2),
                render: (r) => {
                  if (r.killed) {
                    return withTooltip(statusBadge("passed", "killed"),
                      `${(r.killers || []).length} killing test(s)`);
                  }
                  if (r.compiled === false) return statusBadge("warning", "nonviable");
                  return statusBadge("failed", "survived");
                } },
            ],
            rows: perMutant,
            rowId: (r) => r.id,
            pageSize: 12,
          }) : emptyState({
            title: "No per-mutant rows",
            why: "The mutation artifact records a summary but no individual mutants.",
            next: "Re-run the mutation stage to capture them.",
            icon: "list-tree",
          }),
          survivors.length
            ? disclosure("Surviving mutants",
                el("div", { class: "tk-list" }, survivors.map((s) => mono(s))),
                { count: survivors.length })
            : null,
        ]
      : emptyState({
          title: "No mutation audit recorded",
          why: "This task has no mutation artifact, so the kill rate on the certificate cannot be traced here.",
          next: "Re-run the forge's mutation stage for this task.",
          icon: "list-tree",
        });

    /* --- determinism ------------------------------------------------------ */
    const runs = ev.determinism || [];
    const determinismBlock = runs.length
      ? [
          /* withTooltip also sets `title`, so each cell has an accessible
             name - a bare data-tip is invisible to a screen reader. */
          el("div", { class: "det-grid" }, runs.map((r) =>
            withTooltip(
              el("span", { class: `det-cell ${r.clean ? "" : "bad"}`, role: "img" }),
              r.parse_error
                ? `${r.run}: junit unreadable`
                : `${r.run}: ${r.passed}/${r.collected} passed`))),
          disclosure("Per-run results", table({
            dense: true,
            columns: [
              { key: "run", label: "Run", mono: true },
              { key: "collected", label: "Collected", align: "right" },
              { key: "passed", label: "Passed", align: "right" },
              { key: "failed", label: "Failed", align: "right" },
              { key: "errors", label: "Errors", align: "right" },
              { key: "skipped", label: "Skipped", align: "right" },
              { key: "clean", label: "Result",
                sort: (r) => (r.clean ? 1 : 0),
                render: (r) => (r.parse_error
                  ? statusBadge("error", "unreadable")
                  : passFail(r.clean, "clean", "dirty")) },
            ],
            rows: runs,
            rowId: (r) => r.run,
            pageSize: 10,
          }), { count: runs.length }),
        ]
      : emptyState({
          title: "No determinism junit files",
          why: "The shuffled reruns left no junit XML for this task, so the flake bound cannot be traced here.",
          next: "Re-run the forge to regenerate them.",
          icon: "refresh",
        });

    /* --- rollout trajectories -------------------------------------------- */
    const rollouts = ev.rollouts || [];
    const rolloutBlock = rollouts.length
      ? table({
          dense: true,
          caption: "Click a rollout for its full transcript.",
          columns: [
            { key: "model", label: "Model", mono: true },
            { key: "temperature", label: "t", align: "right", mono: true },
            { key: "sample_idx", label: "#", align: "right", mono: true },
            { key: "status", label: "Status",
              render: (r) => statusBadge(
                r.status === "graded" ? "verified" : "warning", r.status) },
            { key: "f2p_passed", label: "F2P", align: "right", mono: true,
              render: (r) => `${r.f2p_passed}/${r.f2p_total}` },
            { key: "p2p_clean", label: "Regressions",
              sort: (r) => (r.p2p_clean ? 1 : 0),
              render: (r) => passFail(r.p2p_clean, "clean", "broken") },
            { key: "cached", label: "Source",
              sort: (r) => (r.cached ? 1 : 0),
              render: (r) => (r.cached ? neutral("cache") : neutral("live")) },
            { key: "completion_chars", label: "Chars", align: "right",
              render: (r) => fmtNum(r.completion_chars) },
          ],
          rows: rollouts,
          rowId: (r) => r.file,
          pageSize: 12,
          onRowClick: (r) => openTranscript(r),
        })
      : emptyState({
          title: "No rollout trajectories on disk",
          why: "Calibration has not written transcripts for this task, so there is nothing to read.",
          next: "Run calibration to produce them:",
          action: cmdRow(`gauntlet calibrate --repo config/repos/<repo>.repo.yaml --task ${d.id}`),
          icon: "activity",
        });

    /* --- requirement map -------------------------------------------------- */
    const reqRows = Object.entries(ev.req_map || {})
      .map(([req, tests]) => ({ req, tests: Array.isArray(tests) ? tests : [tests] }))
      /* R1, R2, … R10 - numeric order, not lexicographic */
      .sort((a, b) => (parseInt(a.req.replace(/\D/g, ""), 10) || 0)
                    - (parseInt(b.req.replace(/\D/g, ""), 10) || 0));

    paint(host,
      sectionHeader("Shortcut probes", {
        count: probes.length,
        description: "Each adversary that tried to game the grader, and the gate that stopped it.",
      }),
      probeBlock,
      sectionHeader("Mutation audit", {
        count: perMutant.length,
        description: "Mutants generated inside the gold diff's own functions. The kill denominator is every mutant that compiled — survivors included — and each one is listed.",
      }),
      mutationBlock,
      sectionHeader("Determinism", {
        count: runs.length,
        description: "Each cell is a full suite run with randomised order and PYTHONHASHSEED.",
      }),
      determinismBlock,
      sectionHeader("Rollout trajectories", {
        count: rollouts.length,
        description: "The live attempts the difficulty band was measured from.",
      }),
      rolloutBlock,
      reqRows.length
        ? disclosure("Requirement ↔ test map", table({
            dense: true,
            columns: [
              { key: "req", label: "Requirement", mono: true, width: "16%" },
              { key: "count", label: "Tests", align: "right", width: "10%",
                sort: (r) => r.tests.length,
                render: (r) => String(r.tests.length) },
              { key: "tests", label: "Covering tests", sort: false,
                render: (r) => el("div", { class: "tk-list" },
                  r.tests.map((x) => mono(x))) },
            ],
            rows: reqRows,
            rowId: (r) => r.req,
            pageSize: 12,
          }), { count: reqRows.length })
        : null,
    );
  }

  /* One rollout's full record. The completion can be enormous, so it goes
     through logViewer (tail-collapsed, filterable, copyable) in a drawer. */
  async function openTranscript(r) {
    const box = el("div", {}, loadingSkeleton({ rows: 4 }));
    detailDrawer({
      title: r.file,
      subtitle: "Rollout transcript",
      badge: statusBadge(r.status === "graded" ? "verified" : "warning", r.status),
      body: box,
      width: "lg",
    });
    let t;
    try {
      t = await fetchJSON(
        `/api/task/${d.id}/rollout?name=${encodeURIComponent(r.file)}`);
    } catch (err) {
      box.replaceChildren(errorState("Transcript could not be read",
        err.message, () => openTranscript(r)));
      return;
    }
    const stripped = t.tamper_stripped || [];
    paint(box,
      el("div", { class: "cluster" },
        /* a rollout that passes F2P is a difficulty signal, not a failure:
           warn so it is reviewed, never green */
        t.f2p_passed > 0
          ? statusBadge("warning", `${t.f2p_passed}/${t.f2p_total} F2P passed`)
          : neutral(`${t.f2p_passed}/${t.f2p_total} F2P passed`),
        passFail(t.p2p_clean, "regressions clean", "regressions broken"),
        t.completion_cached ? neutral("served from cache") : neutral("live call"),
        stripped.length
          ? statusBadge("failed", `${stripped.length} test hunks stripped`)
          : null),
      defList([
        ["Model", mono(t.model)],
        ["Temperature", mono(t.temperature)],
        ["Sample", mono(t.sample_idx)],
        ["Prompt sha256", digestCell(t.prompt_sha256)],
        ["Completion sha256", digestCell(t.completion_sha256)],
      ]),
      t.completion_text
        ? logViewer(t.completion_text, { title: "Completion", tail: 120 })
        : emptyState({
            title: "Empty completion",
            why: "The model returned no text for this rollout; it was still graded.",
            next: "The grade beside it is the evidence.",
            icon: "file-text",
          }),
      stripped.length
        ? disclosure("Test hunks the grader stripped",
            el("div", { class: "tk-list" }, stripped.map((s) => mono(s))),
            { count: stripped.length })
        : null,
    );
  }

  /* ================================================================== FILES ==
     The agent-visible package: pick an artifact, read it rendered.           */
  function filesTab(host) {
    if (!d.files.length) {
      paint(host,
        sectionHeader("Task package", { description: "The agent-visible artifacts." }),
        emptyState({
          title: "No viewable artifacts",
          why: "None of the whitelisted package files exist for this task yet.",
          next: "Re-run the forge's package stage to write them.",
          icon: "package",
        }));
      return;
    }

    const viewer = el("div", { class: "viewer" });
    const meta = el("div", { class: "file-meta" });
    let current = null;           /* guards against a slower fetch overwriting */

    async function openFile(name) {
      current = name;
      list.setSelected(name);
      meta.replaceChildren(mono(name));
      viewer.replaceChildren(loadingSkeleton({ rows: 4 }));
      let f;
      try {
        f = await fetchJSON(
          `/api/task/${d.id}/file?name=${encodeURIComponent(name)}`);
      } catch (err) {
        if (current !== name) return;
        viewer.replaceChildren(errorState("That artifact could not be read",
          err.message, () => openFile(name)));
        return;
      }
      if (current !== name) return;
      const lines = f.content.split("\n").length;
      paint(meta,
        mono(f.name),
        el("span", {}, `${lines} lines · ${new Blob([f.content]).size.toLocaleString()} bytes`),
        f.kind ? neutral(f.kind) : null,
        neutral("read-only"));
      /* `kind` comes from the server's viewer whitelist - never sniffed here */
      if (f.kind === "markdown") {
        viewer.replaceChildren(el("div", { class: "md", html: renderMarkdown(f.content) }));
      } else if (f.kind === "diff") {
        viewer.replaceChildren(renderDiff(f.content));
      } else if (f.kind === "json") {
        /* A truncated or hand-edited artifact must not take the page down:
           show it as text rather than throwing out of this handler. */
        let pretty = null;
        try { pretty = JSON.stringify(JSON.parse(f.content), null, 1); }
        catch { pretty = null; }
        viewer.replaceChildren(pretty === null
          ? numberedPre(f.content)
          : el("pre", {}, pretty));
      } else {
        viewer.replaceChildren(numberedPre(f.content));
      }
    }

    const list = table({
      dense: true,
      columns: [{ key: "name", label: "Artifact", mono: true }],
      rows: d.files.map((name) => ({ name })),
      rowId: (r) => r.name,
      selectedId: d.files[0],
      onRowClick: (r) => openFile(r.name),
    });

    paint(host,
      sectionHeader("Task package", {
        count: d.files.length,
        description: "The agent-visible package beside the grader-side split — hidden tests never enter the agent image.",
      }),
      el("div", { class: "split split-wide" },
        list,
        el("div", { class: "tk-file-view" }, meta, viewer)));

    queueMicrotask(() => openFile(d.files[0]));
  }

  /* ================================================================ HISTORY ==
     Every ledger row ever written for this candidate id.                     */
  async function historyTab(host) {
    host.replaceChildren(loadingSkeleton({ rows: 5 }));
    let ev;
    try {
      ev = await evidence();
    } catch (err) {
      host.replaceChildren(errorState("Ledger history could not be read",
        err.message, () => historyTab(host)));
      return;
    }
    const rows = ev.history || [];
    historyCount = rows.length;
    /* the count is only known once the evidence fetch lands; set it on the
       existing tab rather than rebuilding the bar under the user's focus */
    tabBar.setCount("history", historyCount);

    if (!rows.length) {
      paint(host,
        sectionHeader("Conviction attempts", {
          description: "Ledger rows for this candidate id.",
        }),
        emptyState({
          title: "No ledger rows for this id",
          why: "Nothing has been written to ledger.csv under this candidate id.",
          next: "A conviction run appends a row for every attempt, accepted or not.",
          icon: "book-open",
        }));
      return;
    }

    /* Sums over the rows the API returned - no other source. */
    const accepted = rows.filter((r) => r.accepted === "1").length;
    const cost = rows.reduce((s, r) => s + (parseFloat(r.cost_usd) || 0), 0);
    const wall = rows.reduce((s, r) => s + (parseFloat(r.wall_seconds) || 0), 0);
    const dups = rows.some((r) => r.nearest_dup);

    paint(host,
      metricRow(
        metric(rows.length, "Ledger rows"),
        metric(accepted, "Accepted", { tone: accepted ? "ok" : "" }),
        metric(`$${cost.toFixed(4)}`, "Recorded cost"),
        metric(`${Math.round(wall)}s`, "Wall time")),
      sectionHeader("Conviction attempts", {
        count: rows.length,
        description: "Every ledger row written for this candidate id, newest first.",
      }),
      table({
        dense: true,
        columns: [
          { key: "created_at", label: "When",
            render: (r) => timeAgo(r.created_at) },
          { key: "repo", label: "Repo", mono: true },
          { key: "engine", label: "Engine" },
          { key: "stage_died", label: "Stage died", mono: true,
            render: (r) => (r.stage_died ? r.stage_died : faint("—")) },
          { key: "reason_code", label: "Outcome",
            render: (r) => statusBadge(
              r.accepted === "1" ? "accepted" : "rejected",
              r.reason_code, { mono: true }) },
          dups ? { key: "nearest_dup", label: "Nearest dup", mono: true,
            render: (r) => (r.nearest_dup ? idCell(r.nearest_dup) : faint("—")) } : null,
          { key: "cost_usd", label: "Cost", align: "right",
            render: (r) => (r.cost_usd ? `$${r.cost_usd}` : faint("—")) },
          { key: "wall_seconds", label: "Wall", align: "right",
            render: (r) => (r.wall_seconds
              ? `${Math.round(parseFloat(r.wall_seconds))}s` : faint("—")) },
        ].filter(Boolean),
        rows,
        rowId: (r) => `${r.candidate_id}-${r.created_at}-${r.reason_code}`,
        pageSize: 15,
      }));
  }

  /* ==================================================================== TABS ==
     Four sections, lazily rendered, each owning its own fetch and states.    */
  const body = el("div", {});
  const bar = el("div", {});
  let active = "certificate";
  let historyCount = null;       /* only known once the ledger rows are in */

  /* Built once. Switching tabs moves the selection in place via setValue:
     rebuilding the bar from inside its own onChange destroyed the button the
     user had just activated, dropping focus to <body> and breaking the arrow
     keys for the rest of the visit. */
  const tabBar = tabs([
    ["certificate", "Certificate"],
    ["evidence", "Evidence"],
    ["files", "Files", d.files.length],
    ["history", "History", historyCount],
  ], {
    value: active,
    ariaLabel: "Certificate sections",
    onChange: (key) => {
      if (key === active) return;
      active = key;
      tabBar.setValue(key);
      renderActive();
    },
  });
  bar.replaceChildren(tabBar);

  function paintTabs() { tabBar.setValue(active); }

  function renderActive() {
    /* Each render gets its own slot. Evidence, Files and History fetch before
       they paint, so a tab the user has already left would otherwise resolve
       and overwrite the tab now on screen. Writing into a slot that has since
       been detached is harmless and needs no staleness flag threaded through
       every helper. */
    const slot = el("div", {});
    body.replaceChildren(slot);
    if (active === "certificate") paint(slot, certificateTab());
    else if (active === "evidence") evidenceTab(slot);
    else if (active === "files") filesTab(slot);
    else historyTab(slot);
  }

  /* The stamp and the issue line belong to the page header, which the shell
     owns - the view hands them over once the certificate has loaded. */
  refinePageHead({
    aside: stamp,
    lede: `${cert.engine} engine — certificate issued ${fmtWhen(cert.created_at)}`,
  });

  paintTabs();
  root.replaceChildren(stages, bar, body);
  renderActive();
};
