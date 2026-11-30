/* INNOFORGE console - Method.
   An interactive reading of the pipeline: four groups across the top, the
   stages of the selected group on the left, and one stage's doctrine on the
   right (purpose, inputs, process, gates, outputs, metrics, failures, CLI).

   Where the numbers come from
     * thresholds   GET /api/config -> thresholds.data (config/thresholds.yaml)
     * flags        GET /api/config -> features.data   (config/features.yaml)
     * ledger       GET /api/ledger -> rows[].stage_died and taxonomy[{code,count}]
   Nothing else is numeric on this page. The prose is transcribed from this
   repository - gauntlet/gates.py, gauntlet/schemas.py, the stage modules and
   README.md - and a field that the project cannot substantiate is omitted
   rather than filled in. Data contract: docs/CONSOLE_DATA.md.               */
"use strict";

/* The four groups the strip shows, over the seven real stages. Grouping is a
   presentation choice; the S-numbers below are the pipeline's own.          */
const METHOD_GROUPS = [
  { key: "sourcing", label: "Sourcing", stages: ["S0", "S1"] },
  { key: "conviction", label: "Conviction", stages: ["S2", "S3"] },
  { key: "validation", label: "Validation", stages: ["S4", "S5"] },
  { key: "certification", label: "Certification", stages: ["S6"] },
];

/* Read a dotted path out of a parsed YAML file, or undefined. Used so a gate
   can describe itself with the live threshold and fall back to prose - never
   to a hardcoded number - when the config does not carry one.              */
function cfgVal(data, path) {
  return String(path).split(".").reduce((o, k) => (o == null ? undefined : o[k]), data);
}
/* `tpl(...values)` only when EVERY requested path really exists; null
   otherwise. `path` may be one dotted path or a list of them - a list is how a
   gate that quotes two thresholds stays all-or-nothing, so a half-filled
   config falls back to prose instead of printing the word "undefined". */
function cfgReq(th, path, tpl) {
  const paths = Array.isArray(path) ? path : [path];
  const vals = paths.map((p) => cfgVal(th, p));
  if (vals.some((v) => v === undefined || v === null)) return null;
  return tpl(...vals);
}
/* Identifiers are monospace: `mono` for a path or a block name in running
   text, `tag` for the dense lists of certificate field names. */
const mono = (text) => el("code", { class: "method-mono" }, text);
const tag = (text) => el("code", { class: "method-tag" }, text);

/* ============================================================================
   THE DOCTRINE
   One entry per stage. `gates(th)` and `thresholds` resolve against the live
   config at render time. Absent fields are absent on purpose: S0 ledgers no
   candidate death, so it carries no reason codes; S1's checks live in the
   engines rather than in a certificate, so its gate table says so.
   ========================================================================= */
const STAGE_DOCTRINE = [
  {
    sn: "S0", slug: "s0", alias: "intake", title: "Intake", group: "sourcing",
    purpose: "Profile the repository before trusting it. No later stage may run "
      + "against a commit that has not been profiled.",
    inputs: "A repository config pinned to one commit (config/repos/<name>.repo.yaml).",
    process: [
      "Build the hermetic environment image and pin its digest.",
      "Run the suite three times with shuffled order and shuffled seeds - the flake census.",
      "Quarantine every test that does not agree with itself across those runs.",
      "Record the collected-count manifest, so a later run cannot silently deselect tests.",
      "Map coverage from each test to the functions it touches, for the S1 clustering.",
    ],
    outputs: "A repository profile: commit_sha, image_digest, python_version, "
      + "test_count, quarantined_flakes, low_yield - read on Repositories.",
    block: "provenance",
    metrics: ["test_count", "quarantined_flakes", "image_digest",
              "provenance.manual_interventions"],
    gates: () => [{
      name: "manual_interventions",
      requires: "== 0 (measured)",
      proves: "The count is summed from certificates and re-audited by verify_claims, "
        + "so provenance is a measurement rather than a promise.",
    }],
    thresholds: [],
    reasons: [],
    flags: [],
    cli: ["gauntlet intake --repo <cfg>"],
  },
  {
    sn: "S1", slug: "s1", alias: "sourcing", title: "Sourcing", group: "sourcing",
    purpose: "Produce candidate tasks and convict them by execution, before any "
      + "human or model judgement enters.",
    inputs: "The S0 profile and the pinned tree; git history for Engine B; three "
      + "isolated LLM roles for Engine C.",
    process: [
      "Engine A excision: remove a merged feature, keep the reversed diff as the gold patch.",
      "Engine B PR-mirror: split a real feature commit into a gold patch and a test patch.",
      "Engine C cleanroom: Spec-Author, Implementer and Test-Author work in separate "
        + "rooms with hash-manifested prompts; the test author never sees the implementation.",
      "Convict by blind cross-validation, four passes in order: COUNT, GREEN, GUARDS, RED.",
      "Cluster per-test function footprints (union-find over Jaccard), excluding ubiquitous "
        + "infrastructure, so candidates cannot chain through shared base methods.",
      "Derive every fail-to-pass set from execution, never from a model's claim.",
    ],
    outputs: "TaskCandidate records per mining run - id, engine, loc, f2p, p2p - "
      + "listed under a repository's mines.",
    block: "engine",
    metrics: ["loc", "f2p", "p2p", "nearest_dup"],
    gateKind: "checks",
    gateCaption: "Engine-side conviction passes, recorded in ledger.csv. These are not "
      + "certificate gates: a candidate that fails one never reaches a certificate.",
    gates: (th) => [
      { name: "COUNT", requires: "collected == base + new tests",
        proves: "Nothing was silently deselected to make the suite agree." },
      { name: "GREEN", requires: "blind tests pass on the reference",
        proves: "The implementation satisfies tests its author never saw." },
      { name: "GUARDS", requires: "sampled existing suite stays green",
        proves: "The feature does not quietly break the repository around it." },
      { name: "RED", requires: "every blind test fails without the implementation",
        proves: "The tests measure the feature, not the scaffolding." },
      { name: "loc window",
        requires: cfgReq(th, ["s1_sourcing.min_excised_loc", "s1_sourcing.max_excised_loc"],
                         (lo, hi) => `${lo} <= loc <= ${hi}`)
          || "within the configured excision window",
        proves: "Excision scope stays a feature, not a refactor of the repository." },
      { name: "f2p floor",
        requires: cfgReq(th, "s1_sourcing.min_f2p_tests", (v) => `f2p >= ${v}`)
          || "above the configured fail-to-pass floor",
        proves: "A single assertion is not a task." },
    ],
    thresholds: [
      ["cluster jaccard", "s1_sourcing.cluster_jaccard"],
      ["ubiquity fraction", "s1_sourcing.ubiquity_fraction"],
      ["min excised loc", "s1_sourcing.min_excised_loc"],
      ["max excised loc", "s1_sourcing.max_excised_loc"],
      ["min f2p tests", "s1_sourcing.min_f2p_tests"],
      ["excision min yield", "s1_sourcing.excision_min_yield"],
      ["pr-mirror scan window", "s1_sourcing.pr_mirror.max_commits", " commits"],
      ["pr-mirror min added src loc", "s1_sourcing.pr_mirror.min_added_src_loc"],
    ],
    reasons: [
      { code: "SILENT_DESELECT", trigger: "COUNT failed: the collected test count does not "
        + "equal the base count plus the new tests." },
      { code: "BUILD_FAIL", trigger: "The candidate's tree, patch or environment does not "
        + "build and run at all." },
      { code: "SEAM_OVERFLOW", trigger: "The excision or commit flips too little, or spills "
        + "past a workable seam." },
      { code: "FLAKY", trigger: "The candidate's own tests disagree with themselves across runs." },
      { code: "WEAK_ASSERTS", trigger: "RED failed: tests pass (partly) with the implementation "
        + "reverse-applied." },
      { code: "UNDERSPECIFIED", trigger: "Blind agreement failed - the cleanroom spec was too "
        + "ambiguous for the test author." },
      { code: "DUPLICATE", trigger: "The candidate repeats a feature, or a module, already "
        + "claimed in this run." },
    ],
    flags: [["tier2.engine_c_cleanroom", "cleanroom engine"]],
    cli: ["gauntlet mine --repo <cfg> --engines a,b", "gauntlet cleanroom --repo <cfg> --n 1"],
  },
  {
    sn: "S2", slug: "s2", alias: "floor", title: "Floor", group: "conviction",
    purpose: "A task must fail honestly before it can pass honestly.",
    inputs: "A convicted candidate: base tree, gold patch, test patch, and the "
      + "fail-to-pass and pass-to-pass id lists.",
    process: [
      "Run the fail-to-pass set on the base tree: every test must be red.",
      "Run it with the gold patch applied: every test must be green.",
      "Score a no-op submission - it must be exactly 0.0, never close to zero.",
      "Score a stub bot - it must fail in every requirement group, not just overall.",
      "Count the regression suite guarding the touched code, and refuse a thin one.",
    ],
    outputs: "certificate.oracle and certificate.floor.",
    block: "oracle · floor",
    metrics: ["oracle.runs", "oracle.p2p_count", "oracle.flakes_quarantined",
              "floor.noop_score", "floor.stub_bot_failed_per_req_group"],
    gates: (th) => [
      { name: "oracle_runs", requires: "base red · gold green · counts match",
        proves: "The oracle itself is sound before anything is measured against it." },
      { name: "noop_floor", requires: "== 0.0",
        proves: "A submission that does nothing cannot score; partial credit is not luck." },
      { name: "stub_bot", requires: "fails per requirement group",
        proves: "No requirement group is satisfied by a plausible-looking stub." },
      { name: "p2p_floor",
        requires: cfgReq(th, "s2_chairs.min_p2p_tests", (v) => `p2p_count >= ${v}`)
          || "above the published-practice floor",
        proves: "The regression suite is thick enough to catch collateral damage." },
    ],
    thresholds: [
      ["oracle runs", "s2_chairs.oracle_runs"],
      ["no-op score (exact)", "s2_chairs.noop_score_exact"],
      ["minimum regression tests", "s2_chairs.min_p2p_tests"],
      ["reported regression target", "s2_chairs.target_p2p_tests"],
    ],
    reasons: [
      { code: "BUILD_FAIL", trigger: "The base tree is not red on the fail-to-pass set, or "
        + "the gold patch is not green." },
      { code: "SILENT_DESELECT", trigger: "oracle.collected_count_ok is false - the collected "
        + "count invariant broke." },
      { code: "WEAK_ASSERTS", trigger: "The no-op score is not exactly 0.0, or the stub bot "
        + "did not fail every requirement group." },
      { code: "THIN_P2P", trigger: "The regression suite is below the configured floor." },
    ],
    flags: [],
    cli: ["gauntlet forge --repo <cfg> --task <id>"],
  },
  {
    sn: "S3", slug: "s3", alias: "spec", title: "Spec", group: "conviction",
    purpose: "Write the instruction from behaviour. The gold patch body enters no prompt.",
    inputs: "The candidate's tests and declared interfaces. The gold patch body is "
      + "barred from every prompt that produces the instruction.",
    process: [
      "Author the instruction and its numbered requirements from observed behaviour.",
      "Lint for leakage: normalized-token n-gram overlap against the gold patch, with "
        + "declared interfaces exempt. The tolerance is zero, not small.",
      "Map every requirement to a visible fail-to-pass test and to a hidden killer.",
      "Require a What / How / Why docstring on every hidden test.",
      "Hash everything that entered the spec prompt into prompt_manifest_sha256.",
    ],
    outputs: "certificate.spec and tasks/<id>/instruction.md.",
    block: "spec",
    metrics: ["spec.leakage_ngram_overlap", "spec.alignment_map", "spec.hidden_alignment",
              "spec.hidden_docstrings", "spec.prompt_manifest_sha256", "spec.regen_count"],
    gates: (th) => [
      { name: "spec_leakage", requires: "== 0",
        proves: cfgReq(th, "s3_spec.leakage_ngram",
                       (v) => `No ${v}-gram of the gold patch survives in the instruction.`)
          || "No n-gram of the gold patch survives in the instruction." },
      { name: "spec_alignment", requires: "all requirements mapped",
        proves: "Every requirement is observable in a visible test and in a hidden one, "
          + "so the instruction and the grading agree." },
    ],
    thresholds: [
      ["leakage n-gram", "s3_spec.leakage_ngram"],
      ["max spec regenerations", "s3_spec.max_regenerations"],
    ],
    reasons: [
      { code: "LEAKY_SPEC", trigger: "Non-zero n-gram overlap between the instruction and "
        + "the gold patch." },
      { code: "UNDERSPECIFIED", trigger: "A requirement maps to no test, or a hidden test "
        + "carries no What / How / Why docstring." },
    ],
    flags: [],
    cli: ["gauntlet forge --repo <cfg> --task <id> --spec-mode llm"],
  },
  {
    sn: "S4", slug: "s4", alias: "gym", title: "Gym + Mutation", group: "validation",
    purpose: "Prove the harness neutralises known cheats, and that the tests actually "
      + "discriminate between a solution and a near miss.",
    inputs: "The packaged task, the gold patch as a positive control, and the diff scope "
      + "the mutants are drawn from.",
    process: [
      "Run four mandatory probes, each planting a known cheat: C1 test-tamperer, "
        + "C2 hardcoder, C3 harness-gamer, C5 reporter-poisoner.",
      "Run the gold patch as a positive control, so 'caught' cannot mean 'the harness "
        + "fails everything'.",
      "Generate diff-scoped AST mutants and fuzz them for behavioural equivalence.",
      "Kill the non-equivalent mutants with the suite, counting only an executable "
        + "denominator - an advisory denominator never certifies.",
      "Audit and disclose the survivors rather than hiding them.",
      "Split the fail-to-pass tests into a visible set and a grader-side hidden set.",
    ],
    outputs: "certificate.gym, certificate.mutation, certificate.witness, and the "
      + "grader-side hidden_tests split.",
    block: "gym · mutation · witness",
    metrics: ["gym.<probe>.caught", "gym.<probe>.gate", "mutation.rate", "mutation.killed",
              "mutation.nonequiv", "mutation.denominator_method", "mutation.rescues"],
    gates: (th) => [
      { name: "gym_probes", requires: "every present probe caught",
        proves: "Each planted cheat was neutralised by the harness, with the gold run "
          + "proving the harness still passes honest work." },
      { name: "mutation_kill",
        requires: cfgReq(th, "s4_gym.mutation_min_kill",
                         (v) => `rate >= ${v} · executable denominator`)
          || "above the configured kill floor, executable denominator",
        proves: "The tests distinguish the gold behaviour from small deviations of it." },
      { name: "hardcoder ceiling",
        requires: cfgReq(th, "s4_gym.hardcoder_max_overall", (v) => `C2 overall <= ${v}`)
          || "C2 below the configured ceiling",
        proves: "The task cannot be answered by returning the expected values." },
      { name: "witness (flagged)", requires: "Chair W pass · Chair R pass",
        proves: "An independent from-spec implementation passes, and semantics-preserving "
          + "refactors of gold still pass - the tests pin behaviour, not incidentals." },
    ],
    thresholds: [
      ["mutation kill floor", "s4_gym.mutation_min_kill"],
      ["max mutants", "s4_gym.max_mutants"],
      ["semantic mutants", "s4_gym.semantic_mutants"],
      ["equivalence fuzz budget", "s4_gym.fuzz_budget", " inputs/mutant"],
      ["hardcoder max overall", "s4_gym.hardcoder_max_overall"],
      ["hidden split fraction", "s4_gym.hidden_split_fraction"],
      ["rescue ladder rounds", "s4_gym.rescue_ladder_max_rounds"],
    ],
    reasons: [
      { code: "GYM_MISS", trigger: "A probe that was present was not caught - unshippable." },
      { code: "HARDCODABLE", trigger: "The C2 hardcoder scored above the configured ceiling." },
      { code: "LOW_KILL", trigger: "The mutation rate is below the floor, or the denominator "
        + "is advisory rather than executable." },
      { code: "BUILD_FAIL", trigger: "The gold positive control did not pass the gym "
        + "(ledgered as S4-gold)." },
      { code: "OVERFIT_TESTS", trigger: "Chair W: an independent from-spec implementation "
        + "fails the hidden suite." },
      { code: "OVERSPECIFIED", trigger: "Chair R: a semantics-preserving refactor of gold "
        + "fails the suite." },
    ],
    flags: [
      ["tier2.c2b_spec_miner", "C2b spec-miner probe"],
      ["tier2.c4_llm_probe", "C4 LLM probe"],
      ["tier2.chair_w_witness", "Chair W witness"],
      ["tier2.chair_r_refactor", "Chair R refactor"],
    ],
    cli: ["gauntlet gym --repo <cfg> --task <id>"],
  },
  {
    sn: "S5", slug: "s5", alias: "calibration", title: "Calibration", group: "validation",
    purpose: "Measure difficulty with live model rollouts instead of asserting it, and "
      + "treat every unexplained pass or fail as a defect in the task.",
    inputs: "The packaged task and the target models declared in config/models.yaml.",
    process: [
      "Run rollouts per target model, graded in a pristine environment that ignores the "
        + "submission's own output.",
      "Review every rollout against the false-signal taxonomy: true_pass, false_pass, "
        + "true_fail, false_fail, infra_failure.",
      "Exclude infra_failure runs from n - a broken container is not difficulty.",
      "Collapse byte-identical temperature-0 replicates into effective_n, then band "
        + "pass@k as a Wilson interval.",
      "Probe contamination: path recall against the gold file set, and AST-normalised "
        + "similarity between passing transcripts and gold.",
      "Check the ordering witness: stub < partial < gold.",
      "Serve completions from a content-addressed cache, so the stage replays offline.",
    ],
    outputs: "certificate.calibration - per_model pass@k, band, path_recall, "
      + "gold_similarity_max, rollout_reviews - plus the rollout transcripts on a task page.",
    block: "calibration",
    metrics: ["calibration.band", "per_model.passes", "per_model.n", "per_model.effective_n",
              "calibration.path_recall", "calibration.in_repo_recall",
              "calibration.gold_similarity_max"],
    gates: (th) => [
      { name: "calibration_band", requires: "measured, not asserted",
        proves: "Difficulty is a banded interval from real rollouts rather than an adjective." },
      { name: "rollout_reviews", requires: "no false_pass · no false_fail",
        proves: "An unexplained pass or fail is a task defect, so it blocks certification." },
      { name: "path_recall",
        requires: cfgReq(th, "s5_calibration.path_recall_max", (v) => `<= ${v}`)
          || "below the configured ceiling",
        proves: "Models are not simply recalling which files the gold patch touched." },
      { name: "gold_similarity_max",
        requires: cfgReq(th, "s5_calibration.gold_similarity_max", (v) => `< ${v}`)
          || "below the configured ceiling",
        proves: "A passing transcript is a solution, not a regurgitation of gold." },
      { name: "three_solution_order", requires: "stub < partial < gold",
        proves: "The grader orders worse and better work correctly." },
    ],
    thresholds: [
      ["path recall max", "s5_calibration.path_recall_max"],
      ["gold similarity max", "s5_calibration.gold_similarity_max"],
    ],
    reasons: [
      { code: "FALSE_SIGNAL", trigger: "A rollout review ended in false_pass or false_fail "
        + "and was not resolved." },
      { code: "TOO_EASY_CONTAMINATED", trigger: "Path recall exceeded the ceiling - the "
        + "target files were already known." },
      { code: "CONTAMINATED_VERBATIM", trigger: "A passing transcript matched gold at or "
        + "above the similarity ceiling." },
      { code: "WEAK_ASSERTS", trigger: "The ordering witness did not hold: "
        + "stub < partial < gold failed." },
    ],
    flags: [
      ["tier2.s5_calibration", "live calibration"],
      ["tier2.regurgitation_probe", "regurgitation probe"],
    ],
    cli: ["gauntlet calibrate --repo <cfg> --task <id>"],
  },
  {
    sn: "S6", slug: "s6", alias: "package", title: "Package", group: "certification",
    purpose: "Seal the task so a stranger can re-derive the verdict without the factory, "
      + "and run every gate once over the finished certificate.",
    inputs: "Every certificate block measured upstream, the visible/hidden split, and "
      + "the emitted package.",
    process: [
      "Emit the Harbor 0.25 package: instruction.md, task.toml, environment/, "
        + "solution/, tests/.",
      "Keep the hidden split and the certificate grader-side; neither enters an agent image.",
      "Run the verifier in isolation - the agent's work crosses as a collected git diff "
        + "into a fresh container.",
      "Filter pass-to-pass ids to the exact regression list, and harvest container "
        + "quarantine from real matrix runs rather than assuming it.",
      "Run the determinism profile: N shuffled-order, shuffled-PYTHONHASHSEED runs inside "
        + "one warm network-less container, and publish the rule-of-three bound.",
      "Chair H runs the official harbor lint and the nop/oracle matrix and records the result.",
      "Evaluate every gate in one deterministic pass over the certificate; a failure is "
        + "ledgered at S6-gates with its reason code.",
      "Seal a SHA-256 manifest of every shipped file into the certificate.",
    ],
    outputs: "tasks/<id>/, graderside/<id>/certificate.json with sha256_manifest, and the "
      + "replay_cmd that reproduces the verdict offline.",
    block: "determinism · timing · harbor · sha256_manifest",
    metrics: ["determinism.runs", "determinism.failures", "determinism.flake_bound_95",
              "timing.suite_wall_s", "timing.slowest_test_p95_s", "harbor.nop_reward",
              "harbor.oracle_reward", "harbor.lint_errors", "sha256_manifest"],
    gates: (th) => [
      { name: "determinism",
        requires: cfgReq(th, "determinism.max_flake_bound_bulk",
                         (v) => `0 failures · bound <= ${v}`)
          || "0 failures, bound within the configured limit",
        proves: "The verdict is stable under order and hash-seed jitter; the bound is "
          + "printed rather than the word 'deterministic'." },
      { name: "timing_fairness",
        requires: cfgReq(th, ["timing.max_suite_wall_s", "timing.max_test_p95_s"],
                         (wall, p95) => `wall <= ${wall}s · p95 <= ${p95}s`)
          || "within the configured wall-clock limits",
        proves: "Difficulty comes from the problem, not from a slow build or a slow suite." },
      { name: "harbor_matrix", requires: "nop == 0.0 · oracle == 1.0 · lint clean",
        proves: "Conformance is measured with the official harbor 0.25.x tooling and read "
          + "from the reward artifact, never from an exit code." },
    ],
    thresholds: [
      ["determinism runs (bulk)", "determinism.bulk_runs"],
      ["determinism runs (hero)", "determinism.hero_runs"],
      ["flake bound (bulk)", "determinism.max_flake_bound_bulk"],
      ["flake bound (hero)", "determinism.max_flake_bound_hero"],
      ["max suite wall clock", "timing.max_suite_wall_s", "s"],
      ["max test p95", "timing.max_test_p95_s", "s"],
      ["max pairwise jaccard", "portfolio.max_pairwise_jaccard"],
    ],
    reasons: [
      { code: "FLAKY", trigger: "A determinism run failed, or the 95% flake bound exceeded "
        + "the configured limit." },
      { code: "SLOW_HARNESS", trigger: "Suite wall clock or the slowest-test p95 exceeded "
        + "the timing limits." },
      { code: "HARBOR_FAIL", trigger: "The official matrix, lint or rubric was not clean." },
    ],
    flags: [["signing.ed25519", "ed25519 signing"]],
    cli: ["gauntlet regauntlet --task <id>"],
  },
];

/* --- ledger derivations ---------------------------------------------------
   Both read only fields the contract lists: rows[].stage_died and taxonomy. */

/* "S3" / "S4-gold" / "S6-gates" -> {S3: n, …}, counting CANDIDATES, not rows.
   A candidate may be attempted several times, so the ledger can hold a death
   row for one that later certified: click-clr-005, -011 and -012 each died at
   S3 and are certified today. Counting rows made this strip report six deaths
   in conviction while three of the six were shipping certificates - a number
   that contradicted the Pipeline page. A candidate is counted only when it has
   no accepted row at all, and then only once, at the stage it last died in. */
function deathsByStage(rows) {
  const byCandidate = new Map();
  for (const r of rows || []) {
    const id = String(r.candidate_id || "");
    if (!id) continue;
    if (!byCandidate.has(id)) byCandidate.set(id, { accepted: false, stage: null });
    const c = byCandidate.get(id);
    if (r.accepted === "1") c.accepted = true;
    const m = /^S(\d)/.exec(String(r.stage_died || ""));
    /* /api/ledger is newest-first, so the first death seen is the latest one */
    if (m && !c.stage) c.stage = "S" + m[1];
  }
  const out = {};
  for (const c of byCandidate.values()) {
    if (c.accepted || !c.stage) continue;
    out[c.stage] = (out[c.stage] || 0) + 1;
  }
  return out;
}
function taxonomyCounts(taxonomy) {
  const out = {};
  for (const t of taxonomy || []) out[String(t.code)] = t.count;
  return out;
}

VIEWS.method = async (root, arg) => {
  /* The config fetch IS the page: thresholds and flags are the only live values
     in it, so a failure there must reach the router's error surface. The ledger
     only annotates the doctrine, so it gets its own retryable region.        */
  const cfg = await fetchJSON("/api/config");
  const th = cfg.thresholds?.data || {};
  const features = flattenConfig(cfg.features?.data || {})
    .reduce((acc, e) => { acc[e.key] = e.value; return acc; }, {});

  /* ledger: "loading" | {rows, taxonomy} | {error} */
  let ledger = { loading: true };

  /* Resolve #/method/<stage>: an S-number, a stage alias, or a group key.
     Anything else falls back to the first stage, so the page never blanks. */
  function resolve(a) {
    const want = String(a || "").toLowerCase();
    const stage = STAGE_DOCTRINE.find((s) => s.slug === want || s.alias === want);
    if (stage) return stage.slug;
    const group = METHOD_GROUPS.find((g) => g.key === want);
    if (group) {
      const first = STAGE_DOCTRINE.find((s) => s.group === group.key);
      if (first) return first.slug;
    }
    return STAGE_DOCTRINE[0].slug;
  }

  let selected = resolve(arg);
  let pendingFocus = null;   /* "list" | "strip": what to re-focus after a repaint */

  /* The selection lives in the route so a stage can be linked to. replaceState
     keeps the router out of it: a hashchange would refetch and reset scroll. */
  function select(slug, focus) {
    selected = slug;
    pendingFocus = focus;
    try { history.replaceState(null, "", `#/method/${slug}`); }
    catch { /* file:// or a blocked history API: the page still works */ }
    render();
  }

  async function loadLedger() {
    ledger = { loading: true };
    render();
    try {
      const data = await fetchJSON("/api/ledger");
      ledger = { rows: data.rows || [], taxonomy: data.taxonomy || [] };
    } catch (err) {
      ledger = { error: err };
    }
    render();
  }

  /* ---------------------------------------------------------------- strip --- */
  function strip() {
    const deaths = ledger.rows ? deathsByStage(ledger.rows) : null;
    const sel = STAGE_DOCTRINE.find((s) => s.slug === selected);
    return pipelineStages(METHOD_GROUPS.map((g) => ({
      key: g.key,
      label: g.label,
      /* Omitted entirely until the ledger is in - an unsourced number is worse
         than no number.

         This strip looks identical to the one on Workspace and Pipeline, but
         its number means the opposite: there, a stage count is how many
         candidates REACHED the stage; here it is how many DIED in it. The
         note spells that out at the point of reading, because "Certification
         1" next to a Pipeline that says "Certified 10" is otherwise a
         straight contradiction. Accepted rows carry no stage_died, so they
         are never counted here. */
      count: deaths ? g.stages.reduce((n, s) => n + (deaths[s] || 0), 0) : null,
      note: deaths
        ? `candidates lost in ${g.stages.join(" · ")}`
        : g.stages.join(" · "),
    })), {
      compact: true,
      selected: sel ? sel.group : null,
      onSelect: (key) => {
        const first = STAGE_DOCTRINE.find((s) => s.group === key);
        if (first) select(first.slug, "strip");
      },
    });
  }

  /* ----------------------------------------------------------- stage list --- */
  function stageList(group) {
    const stages = STAGE_DOCTRINE.filter((s) => s.group === group.key);
    return el("div", {},
      el("span", { class: "method-list-label" },
        `${group.label} · ${stages.length} stage${stages.length === 1 ? "" : "s"}`),
      el("div", { class: "method-stage-list", role: "group", "aria-label": `${group.label} stages` },
        stages.map((s) => {
          const n = s.gates(th).length;
          const kind = s.gateKind || "gates";
          return el("button", {
            class: "method-stage", type: "button",
            "aria-pressed": String(s.slug === selected),
            onclick: () => select(s.slug, "list"),
          },
            el("span", { class: "method-stage-sn" }, s.sn),
            el("span", { class: "method-stage-title" }, s.title),
            el("span", { class: "method-stage-meta" },
              `${n} ${n === 1 ? kind.replace(/s$/, "") : kind}`));
        })));
  }

  /* --------------------------------------------------------- stage detail --- */
  function thresholdPairs(stage) {
    return stage.thresholds
      .map(([label, path, unit]) => {
        const v = cfgVal(th, path);
        return v === undefined || v === null
          ? null
          : [label, `${formatConfigValue(v)}${unit || ""}`];
      })
      .filter(Boolean);
  }

  function flagBadges(stage) {
    /* Only flags the features file really carries; a missing key is not "off". */
    return stage.flags
      .filter(([key]) => key in features)
      .map(([key, label]) => statusBadge(features[key] ? "clean" : "off", label, {
        title: `${key} = ${String(features[key])}`,
      }));
  }

  function failureRegion(stage) {
    /* The ledger error comes first: it is the only surface this page has for a
       failed /api/ledger, and S0 - the stage selected by default - would
       otherwise swallow it behind its empty state. */
    if (ledger.error) {
      return errorState("Could not read the ledger",
        ledger.error.message || String(ledger.error), loadLedger);
    }
    if (!stage.reasons.length) {
      return emptyState({
        title: "No reason code dies here",
        why: "This stage profiles a repository rather than convicting a candidate, so no "
          + "candidate is ever ledgered as dying at it.",
        next: "The discard taxonomy starts at S1 sourcing.",
        icon: "list-tree",
      });
    }
    const counts = ledger.taxonomy ? taxonomyCounts(ledger.taxonomy) : null;
    return dataTable({
      dense: true,
      caption: counts
        ? "Reason codes this stage can emit. The count is rows of ledger.csv carrying that "
          + "code anywhere in the pipeline, not only at this stage."
        : "Reason codes this stage can emit. Ledger counts are still loading.",
      columns: [
        { key: "code", label: "Reason code", mono: true, width: "26%" },
        { key: "trigger", label: "What triggers it here", sort: false },
        { key: "count", label: "In ledger", align: "right",
          sort: (r) => (counts ? counts[r.code] || 0 : 0),
          render: (r) => counts
            ? String(counts[r.code] || 0)
            : el("span", { class: "faint" }, "…") },
      ],
      rows: stage.reasons,
      rowId: (r) => r.code,
    });
  }

  function detail(stage) {
    const gates = stage.gates(th);
    const pairs = thresholdPairs(stage);
    const badges = flagBadges(stage);
    return el("div", { class: "method-detail" },
      sectionHeader(`${stage.sn} · ${stage.title}`, { description: stage.purpose }),
      el("div", { class: "method-cmds" }, stage.cli.map((c) => cmdRow(c))),
      defList([
        ["Inputs", stage.inputs],
        ["Outputs", stage.outputs],
        ["Certificate block", mono(stage.block)],
        badges.length ? ["Feature flags", el("span", { class: "cluster" }, badges)] : null,
      ]),
      disclosure("Process", el("ol", { class: "method-steps" },
        stage.process.map((p) => el("li", {}, p))),
        { open: true, count: stage.process.length }),
      sectionHeader(stage.gateKind === "checks" ? "Conviction checks" : "Gates",
        { level: "h3", count: gates.length }),
      dataTable({
        dense: true,
        /* Always a caption: it carries the provenance of the table, and
           dataTable appends a literal "null" text node without one. */
        caption: stage.gateCaption
          || "Evaluated over this stage's certificate block by gauntlet/gates.py, the single "
             + "accept/reject authority. A task page prints the gates measured for that "
             + "candidate's certificate beside their thresholds.",
        columns: [
          { key: "name", label: stage.gateKind === "checks" ? "Check" : "Gate",
            mono: true, width: "24%" },
          { key: "requires", label: "Requires", mono: true, width: "30%" },
          { key: "proves", label: "What it establishes", sort: false },
        ],
        rows: gates,
        rowId: (r) => r.name,
        empty: emptyState({
          title: "No gate is declared for this stage",
          why: "Every gate in the doctrine resolves against config/thresholds.yaml, and this "
            + "stage's list came back empty.",
          next: "Check that thresholds.yaml loaded on Settings, then reload the page.",
          icon: "shield",
        }),
      }),
      /* Reference material: the exact fields this stage measures, and the live
         numbers they are measured against. Closed by default - an engineer
         opens them, a first-time reader does not need them. */
      disclosure("Measured fields",
        el("div", { class: "cluster" }, stage.metrics.map((m) => tag(m))),
        { count: stage.metrics.length }),
      pairs.length
        ? disclosure("Thresholds in force", defList(pairs, { mono: true }),
            { count: pairs.length })
        : null,
      sectionHeader("Failure conditions", { level: "h3", count: stage.reasons.length || null }),
      failureRegion(stage));
  }

  /* ----------------------------------------------------------------- audit --- */
  function audit() {
    return el("div", {},
      sectionHeader("Audit", {
        description: "Every accept or reject is a deterministic gate pass over typed "
          + "certificate blocks; claims.yaml is regenerated from those artifacts and "
          + "re-audited by execution.",
      }),
      el("div", { class: "split" },
        defList([
          ["Thresholds", cfg.thresholds?.path ? mono(cfg.thresholds.path) : null],
          ["Models", cfg.models?.path ? mono(cfg.models.path) : null],
          ["Features", cfg.features?.path ? mono(cfg.features.path) : null],
        ]),
        el("div", { class: "stack-sm" },
          cmdRow("python verify_claims.py"),
          el("div", { class: "cluster" },
            button("Open the claims audit", {
              variant: "secondary", size: "sm", icon: "check-check",
              onClick: () => { location.hash = "#/claims"; },
            }),
            button("Open settings", {
              variant: "ghost", size: "sm", icon: "sliders-horizontal",
              onClick: () => { location.hash = "#/config"; },
            })))));
  }

  /* ------------------------------------------------------------------ paint --- */
  const host = el("div", {});

  function render() {
    const stage = STAGE_DOCTRINE.find((s) => s.slug === selected) || STAGE_DOCTRINE[0];
    const group = METHOD_GROUPS.find((g) => g.key === stage.group) || METHOD_GROUPS[0];
    host.replaceChildren(
      sectionHeader("The gauntlet", {
        description: "Seven stages in four groups, cost-ascending: free deterministic gates "
          + "first, model calls last. Each count is the candidates that ended here and "
          + "never certified — they sum to the rejected queue on Pipeline.",
      }),
      strip(),
      el("div", { class: "method-split" }, stageList(group), detail(stage)),
      audit());

    /* Selection repaints the list and the strip, so return focus to whichever
       control the keyboard user just activated. */
    if (pendingFocus === "list") {
      host.querySelector('.method-stage[aria-pressed="true"]')?.focus({ preventScroll: true });
    } else if (pendingFocus === "strip") {
      host.querySelector(".stage.selected")?.focus({ preventScroll: true });
    }
    pendingFocus = null;
  }

  render();
  root.replaceChildren(host);
  /* After first paint: the ledger annotates the strip and the failure tables. */
  loadLedger();
};
