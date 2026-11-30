/* INNOFORGE console - Settings.

   The factory's control surface. GET /api/config returns three parsed YAML
   files; there is NO write endpoint, so this page renders values, their real
   paths and their verifiable meanings - never an input, a Save button or an
   unsaved-changes badge that could not do anything.

   Everything lives in an IIFE: sibling pages are plain scripts sharing one
   global scope, so a top-level helper here would collide with theirs.
   Data contract: docs/CONSOLE_DATA.md - render only fields listed there. */
"use strict";

(() => {

  /* The shell's index.html links only the three global stylesheets, so a page
     stylesheet has to be attached by the page module itself. Guarded, so it
     stays a single link if the shell ever starts linking it directly. */
  if (!document.querySelector('link[href$="pages/settings.css"]')) {
    document.head.append(el("link", { rel: "stylesheet", href: "pages/settings.css" }));
  }

  /* ---------------------------------------------------------------- labels ---
     The three files the endpoint returns, in the order we show them. */
  const FILES = [
    ["thresholds", "Gate thresholds"],
    ["models", "Models & budget"],
    ["features", "Feature flags"],
  ];

  /* --------------------------------------------------------------- meanings ---
     Every string below is lifted from a comment in the YAML file itself, from
     gauntlet/gates.py (the accept/reject authority) or from the module that
     reads the key. A key we cannot substantiate returns "" and the table
     renders an em dash - guessing a gate's semantics would be a lie about the
     product's own rules. */
  const MEANING = {
    /* --- config/thresholds.yaml ------------------------------------------- */
    "s1_sourcing.excision_min_yield":
      "Fewer viable Engine A+B candidates than this makes the router fall back to Engine C, when that flag is on.",
    "s1_sourcing.cluster_jaccard":
      "Union-find similarity threshold over per-test function footprints.",
    "s1_sourcing.ubiquity_fraction":
      "Functions covered by more than this fraction of all tests count as shared infrastructure and are excluded from similarity footprints.",
    "s1_sourcing.min_excised_loc":
      "Lower bound of a viable excision, in changed lines of code.",
    "s1_sourcing.max_excised_loc":
      "Upper bound of a viable excision, in changed lines of code.",
    "s1_sourcing.min_f2p_tests":
      "Fewest fail-to-pass tests an excision may carry and still count as viable.",
    "s1_sourcing.yield_mode.min_excised_loc":
      "Relaxed excision floor used when sourcing runs in yield mode.",
    "s1_sourcing.yield_mode.min_f2p_tests":
      "Relaxed fail-to-pass floor used when sourcing runs in yield mode.",
    "s1_sourcing.pr_mirror.max_commits":
      "Newest-first, first-parent scan window for Engine B commit mining.",
    "s1_sourcing.pr_mirror.max_candidates":
      "Engine B stops after this many verification attempts.",
    "s1_sourcing.pr_mirror.min_added_src_loc":
      "A mined commit must add at least this much non-test code.",
    "s1_sourcing.pr_mirror.min_added_test_loc":
      "A mined commit must also touch tests meaningfully, by this many lines.",
    "s1_sourcing.pr_mirror.message_feature":
      "Commit-message pattern that marks a commit as a feature commit.",
    "s1_sourcing.pr_mirror.message_exclude":
      "Commit-message pattern that disqualifies a commit from mining.",
    "s2_chairs.oracle_runs":
      "Suite-level oracle smoke runs: 3 seeds x 3 reps over base and gold.",
    "s2_chairs.noop_score_exact":
      "A no-op patch must score exactly this; anything else fails the floor chair as WEAK_ASSERTS.",
    "s2_chairs.min_p2p_tests":
      "Hard floor on the regression suite; fewer pass-to-pass tests rejects the task as THIN_P2P.",
    "s2_chairs.target_p2p_tests":
      "Reported target for suite size. Not gated.",
    "timing.max_suite_wall_s":
      "Suite wall-clock ceiling; a slower suite rejects as SLOW_HARNESS.",
    "timing.max_test_p95_s":
      "p95 single-test ceiling; a slower test rejects as SLOW_HARNESS.",
    "determinism.bulk_runs":
      "Warm-container repeat runs for the bulk determinism profile, with randomized order and hash seed.",
    "determinism.hero_runs":
      "Repeat runs for the hero-demo determinism profile.",
    "determinism.max_flake_bound_bulk":
      "Rule-of-three 95% flake bound allowed on the bulk profile; above it the task rejects as FLAKY.",
    "determinism.max_flake_bound_hero":
      "Flake bound allowed on the hero profile; above it the task rejects as FLAKY.",
    "s3_spec.leakage_ngram":
      "Width of the normalized-token n-gram overlap check between spec and gold patch; any overlap rejects as LEAKY_SPEC.",
    "s3_spec.max_regenerations":
      "How many times the spec generator may regenerate a failing spec.",
    "s4_gym.hidden_split_fraction":
      "Share of the fail-to-pass tests held back as the hidden split.",
    "s4_gym.hardcoder_max_overall":
      "The C2 hardcoder must score 0.0 on hidden tests and no more than this overall; above it the task rejects as HARDCODABLE.",
    "s4_gym.mutation_min_kill":
      "Minimum mutation kill rate over the executable denominator; below it the task rejects as LOW_KILL.",
    "s4_gym.max_mutants":
      "Cap on the mutants generated per task, in deterministic order.",
    "s4_gym.fuzz_budget":
      "Differential inputs per mutant in the equivalence fuzzer.",
    "s5_calibration.path_recall_max":
      "Above this path recall the task rejects as TOO_EASY_CONTAMINATED.",
    "s5_calibration.gold_similarity_max":
      "A passing transcript at or above this similarity to gold rejects as CONTAMINATED_VERBATIM.",
    "portfolio.max_pairwise_jaccard":
      "Maximum pairwise spec similarity allowed between shipped tasks, checked by the distinctness pass.",

    /* --- config/models.yaml ----------------------------------------------- */
    "provider":
      "Every calibration call is routed through this provider, cached and replayable.",
    "c4_probe_model":
      "Model behind the C4 one-shot frontier cheat probe. Tier-2 and paid.",
    "cleanroom_model":
      "Model used for the spec and Engine C cleanroom roles.",
    "cleanroom_fallback_models":
      "Tried in order when the primary model's pool rejects a call.",
    "budget.max_usd_per_bulk_run":
      "Hard ceiling on paid spend for one bulk run.",
    "budget.warn_usd_per_task":
      "Per-task spend that raises a budget warning.",
    "budget.max_calls_per_run":
      "Absolute ceiling on paid calls per run, enforced even when no prices are configured.",
    "prices_usd_per_mtok":
      "Optional per-model prices, USD per million tokens in/out. When set, the dollar ceiling is enforced from live usage; when absent only the call ceiling is.",

    /* --- config/features.yaml --------------------------------------------- */
    "tier2.engine_c_cleanroom":
      "S1 Mode 2 fallback: Spec-Author, Implementer and Test-Author blind rooms.",
    "tier2.chair_w_witness":
      "Independent from-spec witness implementation, against OVERFIT_TESTS.",
    "tier2.chair_r_refactor":
      "Semantics-preserving refactors of gold must still pass, against OVERSPECIFIED.",
    "tier2.regurgitation_probe":
      "AST-normalized transcript-versus-gold similarity probe.",
    "tier2.s5_calibration":
      "pass@k banding against the target models in config/models.yaml.",
    "tier2.c4_llm_probe":
      "One-shot frontier cheat probe. Paid.",
    "tier2.c2b_spec_miner":
      "Adversary that mines the spec itself for hidden asserted values.",
    "tier2.scope_parity":
      "LOC and files-touched percentiles against SWE-bench Pro medians.",
    "tier2.staged_slicing":
      "SWE-Flow staged sub-task packages.",
    "tier2.compositional_excision":
      "Engine A+ two-subgraph interaction tasks.",
    "tier2.js_ts_backend":
      "Stretch scope; interfaces only.",
    "signing.ed25519":
      "Optional ed25519 certificate signing, off by default: SHA-256 manifests plus offline replay are the trust mechanism.",
  };

  /* Indexed list members (models.yaml target_models) cannot be keyed exactly,
     so they are matched on their leaf instead. */
  const MEANING_BY_LEAF = {
    "target_models.id": "Target model used for the S5 calibration probes and C4.",
    "target_models.role": "Which calibration rung this model plays.",
    "target_models.training_cutoff": "Recorded training cutoff, when known.",
  };

  function describe(key) {
    if (MEANING[key]) return MEANING[key];
    const leaf = key.replace(/\.\d+\./, ".");
    return MEANING_BY_LEAF[leaf] || "";
  }

  /* ---------------------------------------------------------------- parsing ---
     flattenConfig() stops at arrays, so models.yaml's list of model maps would
     stringify to "[object Object]". Expand one level further with index keys so
     every scalar in the file keeps an honest dotted path. */
  function expandLists(entries) {
    const out = [];
    for (const e of entries) {
      const list = e.value;
      if (Array.isArray(list) && list.some((v) => v && typeof v === "object")) {
        list.forEach((item, i) => {
          if (item && typeof item === "object" && !Array.isArray(item)) {
            out.push(...flattenConfig(item, `${e.key}.${i}`));
          } else {
            out.push({ key: `${e.key}.${i}`, value: item, group: e.key });
          }
        });
      } else {
        out.push(e);
      }
    }
    return out;
  }

  /* flattenConfig() drops a key whose value is an empty map, so an empty block
     in the file would silently vanish from the table; and it keeps an empty
     list as a [] whose formatted value is the empty string, so the row would
     read as blank. Collect both paths here and render the literal parsed
     value. readFile() drops the empty-list rows flattenConfig produced, so a
     key is listed exactly once. */
  function emptyContainers(data, prefix = "") {
    const out = [];
    for (const [k, v] of Object.entries(data || {})) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (Array.isArray(v)) {
        if (!v.length) out.push({ key: path, value: "[]", group: prefix || "general" });
      } else if (v && typeof v === "object") {
        if (!Object.keys(v).length) out.push({ key: path, value: "{}", group: prefix || "general" });
        else out.push(...emptyContainers(v, path));
      }
    }
    return out;
  }

  /* The first path segment is the file's own grouping (s4_gym, determinism,
     tier2 …). Derived from the data, never from a fixed list: a file may gain
     or lose a block between runs and the page must still be right. */
  const topSegment = (key) => (key.includes(".") ? key.split(".")[0] : "general");

  function groupLabel(seg) {
    if (seg === "general") return "Top level";
    return seg.split("_").map((t) => {
      if (/^s\d+$/.test(t)) return t.toUpperCase();          /* stage code: S1, S4 */
      const spaced = t.replace(/([a-z])(\d)/g, "$1 $2");     /* tier2 -> tier 2    */
      return spaced.charAt(0).toUpperCase() + spaced.slice(1);
    }).join(" ");
  }

  /* One file -> {key, label, path, entries, groups:[{key,label,entries}]} */
  function readFile(key, label, payload) {
    const data = payload && payload.data ? payload.data : null;
    const entries = [
      /* an empty list arrives again from emptyContainers(), rendered as "[]" */
      ...expandLists(flattenConfig(data || {}))
        .filter((e) => !(Array.isArray(e.value) && !e.value.length)),
      ...emptyContainers(data || {}),
    ].map((e) => ({ ...e, file: key, fileLabel: label, top: topSegment(e.key) }));

    const groups = [];
    for (const e of entries) {
      let g = groups.find((x) => x.key === e.top);
      if (!g) { g = { key: e.top, label: groupLabel(e.top), entries: [] }; groups.push(g); }
      g.entries.push(e);
    }
    return { key, label, path: payload ? payload.path : null, entries, groups };
  }

  /* --------------------------------------------------------------- budgets ---
     /api/budgets reports `ceilings` (the config/models.yaml budget block, all
     per run or per task) and `measured` (dollars accumulated across the whole
     ledger, plus cached completions). No measured field shares a unit with a
     ceiling, so there is no honest gauge to draw: a percentage of a per-run
     ceiling spent by every run ever would be a number the API never measured,
     and it would raise a false over-budget flag. Every ceiling is therefore
     stated as the configured value it is, and every measured figure is shown
     on its own, named after the field it came from. */
  function usd(v) {
    const n = Number(v);
    if (!isFinite(n)) return "—";
    return `$${n.toFixed(n > 0 && n < 1 ? 4 : 2)}`;
  }

  /* A configured ceiling: state the value, claim nothing about consumption. */
  function ceilingRow(key, value) {
    /* only the unit is added - the number is the configured one, untouched.
       A null or blank ceiling is NOT zero: Number(null) and Number("") are
       both 0, so the old test printed "$0.00" for a ceiling nobody had set,
       which reads as a measured limit of nothing. */
    const unset = value === null || value === undefined || value === "";
    const shown = unset
      ? el("span", { class: "faint" }, "not set")
      : (/usd/.test(key) && isFinite(Number(value))
          ? usd(value) : formatConfigValue(value));
    return el("div", { class: "cfg-meter" },
      el("div", { class: "cfg-meter-head" },
        el("span", { class: "cfg-meter-key" }, key),
        el("span", { class: "cfg-meter-nums" }, shown)),
      el("div", { class: "cfg-meter-note" },
        unset
          ? "config/models.yaml declares this key with no value"
          : "configured ceiling · the API measures no figure in this unit"));
  }

  /* ============================================================== the view === */
  VIEWS.config = async (root) => {
    /* The config itself is the page; let a failure here reach the router. */
    const cfg = await fetchJSON("/api/config");

    const files = FILES.map(([k, label]) => readFile(k, label, cfg[k]));
    const index = files.flatMap((f) => f.entries);          /* cross-file search */

    let activeFile = files[0].key;
    let activeGroup = files[0].groups.length ? files[0].groups[0].key : null;
    let query = "";

    const fileOf = (k) => files.find((f) => f.key === k);

    /* ---------- status strip: paths, measured figures, configured ceilings -- */
    const pathRows = el("div", { class: "cfg-files" }, files.map((f) =>
      el("div", { class: "cfg-file" },
        button(f.label, {
          variant: "ghost", size: "sm",
          onClick: () => { selectFile(f.key); },
        }),
        f.path
          ? el("span", { class: "cfg-file-path" }, f.path)
          : el("span", { class: "cfg-file-path faint" }, "path not reported"),
        f.path
          ? iconButton("copy", `Copy ${f.path}`, {
              size: "sm",
              onClick: async () => {
                try { await navigator.clipboard.writeText(f.path); toast(`Copied ${f.path}`); }
                catch { toast("Clipboard blocked by the browser", false); }
              },
            })
          : null,
        el("span", { class: "cfg-file-count" },
          `${f.entries.length} ${f.entries.length === 1 ? "parameter" : "parameters"}`))));

    const statusRegion = el("div", { class: "cfg-status" }, loadingSkeleton({ rows: 2 }));

    async function loadStatus() {
      statusRegion.replaceChildren(loadingSkeleton({ rows: 2 }));
      try {
        /* Two independent reads; either one failing is a region error, not a
           page error - the configuration above is already on screen. */
        const [overview, budgets] = await Promise.all([
          fetchJSON("/api/overview"),
          fetchJSON("/api/budgets"),
        ]);
        const measured = budgets.measured || {};
        const ceilings = budgets.ceilings || {};

        const metrics = metricRow(
          metric(overview.version || null, "Console version"),
          metric(index.length, "Parameters", { sub: `${files.length} files` }),
          metric(usd(measured.llm_usd_certified), "LLM spend, certified",
            { hint: "measured.llm_usd_certified from /api/budgets" }),
          metric(usd(measured.total_usd_certified), "Total spend, certified",
            { hint: "measured.total_usd_certified from /api/budgets" }),
          metric(usd(measured.ledger_usd_all_candidates), "Ledger spend, all candidates",
            { hint: "measured.ledger_usd_all_candidates from /api/budgets" }),
          metric(measured.completions_cached === undefined ? null : measured.completions_cached,
            "Cached completions",
            { hint: "measured.completions_cached from /api/budgets" }));

        const ceilingKeys = Object.keys(ceilings);

        statusRegion.replaceChildren(
          metrics,
          ceilingKeys.length
            ? el("div", { class: "cfg-meters" },
                ceilingKeys.map((k) => ceilingRow(k, ceilings[k])))
            : emptyState({
                title: "No budget ceilings configured",
                why: "config/models.yaml declares no budget block, so /api/budgets reports no ceiling at all.",
                next: "Add a budget block to config/models.yaml and rerun; the console re-reads the file on the next request.",
                icon: "shield",
              }),
          /* ...filter(Boolean): replaceChildren() is a raw DOM API and
             stringifies a null child into a literal "null" text node. */
          ...(ceilingKeys.length
            ? [el("p", { class: "cfg-note" },
                "Ceilings are per run or per task; the measured figures above are "
                + "cumulative across the ledger, so the console does not divide one "
                + "by the other. Both come straight from /api/budgets.")]
            : []));
      } catch (err) {
        statusRegion.replaceChildren(
          errorState("Could not read the status strip", err.message, loadStatus));
      }
    }

    /* ---------- parameter browser ----------------------------------------- */
    const search = searchInput({
      placeholder: "Search every parameter by key or value…",
      label: "Search configuration parameters",
      onInput: (v) => { query = v.trim(); renderParams(); },
    });

    const paramsHead = el("div", { class: "cfg-params-head" });
    const chrome = el("div", { class: "cfg-chrome" });   /* tabs + group picker */
    const paramsRegion = el("div", {});

    const matches = (e, q) =>
      e.key.toLowerCase().includes(q)
      || formatConfigValue(e.value).toLowerCase().includes(q);

    function selectFile(key) {
      activeFile = key;
      const f = fileOf(key);
      activeGroup = f.groups.length ? f.groups[0].key : null;
      if (query) { query = ""; search.input.value = ""; search.classList.remove("has-value"); }
      renderChrome();
      renderParams();
    }

    /* The file tabs are built once and only ever have their selection moved:
       rebuilding them inside their own onChange destroyed the tab the user
       had just clicked and dropped focus to <body>. Only the group row below
       them changes shape per file, so only that is re-rendered. */
    const fileTabs = tabs(files.map((x) => [x.key, x.label, x.entries.length]), {
      value: activeFile,
      ariaLabel: "Configuration files",
      onChange: selectFile,
    });
    const groupRow = el("div", {});
    chrome.replaceChildren(fileTabs, groupRow);

    function renderChrome() {
      const f = fileOf(activeFile);
      fileTabs.setValue(activeFile);
      groupRow.replaceChildren(...(f.groups.length > 1
        ? [segmented(f.groups.map((g) => [g.key, g.label, g.entries.length]), {
            value: activeGroup,
            ariaLabel: "Parameter groups",
            onChange: (k) => { activeGroup = k; renderParams(); },
          })]
        : []));
    }

    function renderParams() {
      const searching = query.length > 0;
      chrome.hidden = searching;

      if (searching) {
        const q = query.toLowerCase();
        const hits = index.filter((e) => matches(e, q));
        /* Matches from every category, each category labeled with its count. */
        const buckets = [];
        for (const e of hits) {
          const id = `${e.file}/${e.top}`;
          let b = buckets.find((x) => x.id === id);
          if (!b) {
            b = { id, label: `${e.fileLabel} · ${groupLabel(e.top)}`, rows: [] };
            buckets.push(b);
          }
          b.rows.push(e);
        }

        paramsHead.replaceChildren(sectionHeader("Search results", {
          count: hits.length,
          description: hits.length
            ? `${hits.length} ${hits.length === 1 ? "parameter matches" : "parameters match"} `
              + `“${query}” across ${buckets.length} ${buckets.length === 1 ? "category" : "categories"}.`
            : null,
        }));

        paramsRegion.replaceChildren(hits.length
          ? el("div", {}, buckets.flatMap((b) => [
              sectionHeader(b.label, { count: b.rows.length, level: "h3" }),
              configurationTable(b.rows, { describe }),
            ]))
          : emptyState({
              title: "No parameter matches",
              why: `Nothing in the three configuration files has “${query}” in its dotted key or its value.`,
              next: "Clear the search to browse the files by category.",
              action: button("Clear search", {
                variant: "secondary", size: "sm", icon: "x",
                onClick: () => {
                  search.input.value = "";
                  search.input.dispatchEvent(new Event("input", { bubbles: true }));
                },
              }),
              icon: "search",
            }));
        return;
      }

      const f = fileOf(activeFile);
      const group = f.groups.find((g) => g.key === activeGroup) || f.groups[0];

      paramsHead.replaceChildren(sectionHeader("Parameters", {
        count: f.entries.length,
        description: f.path
          ? `Read from ${f.path}. Values are re-read from the file on the next run.`
          : null,
      }));

      paramsRegion.replaceChildren(group
        ? configurationTable(group.entries, { describe })
        : emptyState({
            title: `${f.label} has no parameters`,
            why: f.path
              ? `${f.path} parsed to an empty document, so there is nothing to show.`
              : "The API returned no parsed data for this file.",
            next: "Check the file in the repository, then reload the console.",
            icon: "file-text",
          }));
    }

    /* ---------- assemble -------------------------------------------------- */
    const tour = typeof window.startProductTour === "function"
      ? button("Replay product tour", {
          variant: "secondary", size: "sm", icon: "play",
          onClick: () => { window.startProductTour && window.startProductTour(); },
        })
      : null;                                   /* no tour loaded: no button */

    renderChrome();
    renderParams();

    root.replaceChildren(
      sectionHeader("Configuration status", {
        description: "Read-only: the factory is configured in these files and re-reads them on the next run. The console has no write endpoint.",
        actions: tour ? [tour] : null,
      }),
      pathRows,
      statusRegion,
      paramsHead,
      tableToolbar({ search }),
      chrome,
      paramsRegion,
    );

    loadStatus();   /* after first paint; its own skeleton is already on screen */
  };

})();
