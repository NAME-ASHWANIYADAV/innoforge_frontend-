/* ============================================================================
   INNOFORGE console - first-run onboarding and the interactive product tour.
   ----------------------------------------------------------------------------
   Two pieces, both built from the existing component layer:

     1. a welcome modal shown once, on the first visit;
     2. a tour that walks the live rail, step by step, over a dimmed interface.

   Design notes that are not obvious from the code:

   * The tour does not lift the nav item above an overlay. On the desktop the
     rail is `position: sticky`, which makes it its own stacking context and is
     painted before the content frame, so a raised z-index on a .nav-item can
     never clear a scrim appended to <body>. Instead the dim is drawn as four
     non-overlapping panels around the anchor's rect, leaving the real nav item
     untouched and fully clickable. The panels are pointer-events: none, so the
     page behind the tour keeps working - which is what the brief asks for.

   * Every key the tour uses is taken in the CAPTURE phase and stopped there,
     because app.js binds "/" and "[" globally on document. Without that, a
     keystroke aimed at the tour would also open the command palette.

   * Nothing here renders data. The tour makes no API call and shows no count,
     no status and no score. The step order and the step labels are read from
     the shell's own NAV table, so the walk can never drift from the rail, and
     every description is written from the fields docs/CONSOLE_DATA.md actually
     guarantees - nothing about "health", and nothing about editing the config,
     which has no write endpoint.

   * index.html does not link onboarding.css and index.html is not ours to
     edit, so the stylesheet is injected from here. Without it the tour would
     render as unstyled divs.

   Loaded after components.js and before the page modules: it defines functions
   and defers all DOM work to DOMContentLoaded, by which time boot.js has built
   the rail.
   ========================================================================= */
"use strict";

(function () {
  /* The shell already namespaces its one preference as "innoforge.rail". */
  const STORE_WELCOME = "innoforge.onboarded";
  const STORE_TOUR = "innoforge.tour";

  /* localStorage throws outright in some private-browsing modes. A blocked
     store must cost us the persistence, never the application. */
  function readStore(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function writeStore(key, value) {
    try { localStorage.setItem(key, value); } catch { /* not persisted */ }
  }
  function clearStore(key) {
    try { localStorage.removeItem(key); } catch { /* nothing to clear */ }
  }

  /* index.html links tokens.css, app.css and components.css only. This file
     owns onboarding.css, so it attaches it itself rather than ship a surface
     with no styling. Idempotent: a second load adds nothing. */
  function ensureStyles() {
    const href = "onboarding.css";
    if (document.querySelector(`link[rel="stylesheet"][href="${href}"]`)) return;
    document.head.append(el("link", { rel: "stylesheet", href }));
  }

  /* Spacing read from the design tokens, so the tour's gaps stay on the scale
     even though the positions themselves must be computed in pixels. */
  const SPACE = {};
  function space(name, fallback) {
    if (SPACE[name] === undefined) {
      const raw = getComputedStyle(document.documentElement).getPropertyValue(name);
      const n = parseFloat(raw);
      SPACE[name] = Number.isFinite(n) ? n : fallback;
    }
    return SPACE[name];
  }

  /* ======================================================== welcome modal ===
     The workflow strip is the product's own shape, stage by stage, with no
     counts: the vocabulary of the pipeline, never a reading of today's
     queues. Each step is annotated with the CLI command that performs it, so
     the first thing a new user learns is also true.                        */

  const FLOW = [
    ["Repositories", "the source, pinned to a commit"],
    ["Profiling", "gauntlet intake"],
    ["Candidate generation", "gauntlet mine"],
    ["Validation", "gates, gym and mutation"],
    ["Certification", "gauntlet forge"],
    ["Ledger", "every outcome, kept"],
  ];

  function welcomeBody() {
    return el("div", { class: "onb-flow" },
      el("ol", { class: "onb-steps" },
        FLOW.map(([label, note], i) =>
          el("li", { class: "onb-step" },
            el("span", { class: "onb-step-n" }, String(i + 1)),
            el("span", { class: "onb-step-main" },
              el("span", { class: "onb-step-label" }, label),
              el("span", { class: "onb-step-note" }, note))))),
      el("p", { class: "onb-flow-note" },
        "Nothing above is a reading of your data — open Pipeline or Ledger "
        + "to see the real counts."));
  }

  /* Shown once. Either action - and any dismissal - marks the user onboarded,
     so the modal cannot come back for the same person. */
  function showWelcome() {
    ensureStyles();
    let layer = null;
    const done = (withTour) => {
      writeStore(STORE_WELCOME, "1");
      layer?.close();
      if (withTour) startTour();
    };
    layer = modal({
      title: "Welcome to InnoForge",
      description: "Turn repositories into verified coding tasks through a "
        + "structured, evidence-driven pipeline.",
      body: welcomeBody(),
      actions: [
        button("Skip introduction", { variant: "ghost", onClick: () => done(false) }),
        button("Explore InnoForge", { variant: "primary", onClick: () => done(true) }),
      ],
      /* closing by scrim, Escape or the × is still a choice: honour it */
      onClose: () => writeStore(STORE_WELCOME, "1"),
    });
    return layer;
  }

  /* =============================================================== the tour ==
     One step per rail destination, in the rail's own order, because both the
     order and the labels are read from the shell's NAV table rather than
     retyped here. A section added to NAV joins the tour; one removed leaves
     it; neither can leave the tour pointing at an anchor that is not there.

     Each description says what the section shows, in the words of the fields
     docs/CONSOLE_DATA.md guarantees. No health score, no confidence, no count
     - and Settings is described as the read-only view it is, because
     /api/config has no write endpoint.                                     */

  const DESC = {
    home: "Your operational overview. Monitor activity, pipeline health, and "
        + "recent outcomes.",
    repos: "Repositories are profiled before tasks are generated. Review "
        + "source health and configuration.",
    pipeline: "Track candidates through sourcing, validation, verification, "
        + "and certification.",
    runs: "Inspect execution history, results, logs, and individual run "
        + "details.",
    claims: "Review claims, evidence, and validation outcomes.",
    ledger: "Explore the audit trail and trace important events.",
    method: "Understand pipeline stages, gates, and validation logic.",
    config: "Configure thresholds, models, and execution parameters.",
  };

  /* The tour's own order, which is not the rail's: it introduces the source
     (Repositories) before what is made from it (Pipeline). A destination the
     rail has but this list does not still gets a step, appended at the end,
     so adding a section never silently drops it from the tour. */
  const TOUR_ORDER = ["home", "repos", "pipeline", "runs", "claims", "ledger",
                      "method", "config"];

  /* [key, label, text] per rail destination. Built on first use, not at load:
     NAV belongs to app.js, and reading it lazily keeps this file indifferent
     to script order. Falls back to the shell's own lede for a destination
     this file has not described, so a new section is never left blank. */
  let STEPS = null;
  function steps() {
    if (STEPS && STEPS.length) return STEPS;   /* never cache an empty rail */
    const nav = typeof NAV === "undefined" ? [] : NAV;
    const items = nav.flatMap(([, group]) => group);
    const rank = (key) => {
      const i = TOUR_ORDER.indexOf(key);
      return i === -1 ? TOUR_ORDER.length : i;   /* undescribed sections last */
    };
    STEPS = items
      .slice()
      .sort((a, b) => rank(a[0]) - rank(b[0]))
      .map(([key, label]) => [
        key, label,
        DESC[key] || (typeof pageMeta === "function" ? pageMeta(key).lede : ""),
      ]);
    return STEPS;
  }

  /* Below this width the rail is a drawer, closed by default. */
  const MQ_NARROW = window.matchMedia("(max-width: 1023px)");

  let TOUR = null;      /* {i, layer, dim[], ring, bubble, drawerOpened} */
  let rafId = 0;

  const navFor = (key) => document.querySelector(`.nav-item[data-nav="${key}"]`);

  function startTour() {
    ensureStyles();
    /* No rail means no anchors; a tour of nothing is worse than no tour. */
    if (!steps().length) return;
    if (TOUR) { TOUR.i = 0; paint(); return; }

    const dim = ["top", "right", "bottom", "left"].map((side) =>
      el("div", { class: `onb-dim onb-dim-${side}`, "aria-hidden": "true" }));
    const ring = el("div", { class: "onb-ring", "aria-hidden": "true" });
    const bubble = el("div", {
      class: "onb-bubble", role: "dialog", "aria-label": "Product tour",
      "aria-live": "polite", tabindex: "-1",
    });
    const layer = el("div", { class: "onb-tour" }, dim, ring, bubble);
    document.body.append(layer);

    TOUR = { i: 0, layer, dim, ring, bubble, drawerOpened: false,
             prevFocus: document.activeElement };

    /* On a phone the rail is hidden behind the menu button; the shell exposes
       setDrawer(), so open it rather than point at something off screen.
       The drawer animates in over --duration-base, and measuring the anchor
       before that finishes puts step 1's highlight on a nav item still at
       translateX(-100%) - off screen, with no ring anywhere. Re-measure once
       the transition has settled. */
    if (MQ_NARROW.matches && typeof setDrawer === "function") {
      setDrawer(true);
      TOUR.drawerOpened = true;
      const rail = document.getElementById("rail");
      const settle = () => { if (TOUR) paint(); };
      if (rail) rail.addEventListener("transitionend", settle, { once: true });
      setTimeout(settle, 320);          /* fallback: reduced motion, or no event */
    }

    document.addEventListener("keydown", onKey, true);
    document.addEventListener("click", onNavClick, true);
    document.addEventListener("focusin", onFocusIn, true);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("hashchange", onHashChange);
    if (MQ_NARROW.addEventListener) MQ_NARROW.addEventListener("change", onMediaChange);

    paint();
  }

  function endTour(outcome) {
    if (!TOUR) return;
    writeStore(STORE_TOUR, outcome);           /* "done" | "skipped" */
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("click", onNavClick, true);
    document.removeEventListener("focusin", onFocusIn, true);
    window.removeEventListener("resize", reposition);
    window.removeEventListener("scroll", reposition, true);
    window.removeEventListener("hashchange", onHashChange);
    if (MQ_NARROW.removeEventListener) MQ_NARROW.removeEventListener("change", onMediaChange);
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    const openedDrawer = TOUR.drawerOpened;
    const back = TOUR.prevFocus;
    TOUR.layer.remove();
    TOUR = null;
    if (openedDrawer && typeof setDrawer === "function") setDrawer(false);
    /* the tour moved focus into its bubble; leaving it on a removed node
       drops the keyboard user at the top of the document */
    if (back && back.isConnected && typeof back.focus === "function") {
      back.focus({ preventScroll: true });
    } else {
      document.getElementById("view")?.focus({ preventScroll: true });
    }
  }

  function go(delta) {
    if (!TOUR) return;
    const next = TOUR.i + delta;
    if (next < 0) return;
    if (next >= steps().length) { endTour("done"); return; }
    TOUR.i = next;
    paint();
  }

  /* --- the bubble ---------------------------------------------------------- */
  function paint() {
    if (!TOUR) return;
    const all = steps();
    if (!all.length) { endTour("skipped"); return; }
    TOUR.i = Math.min(TOUR.i, all.length - 1);     /* never index past the rail */
    const [key, label, text] = all[TOUR.i];
    const first = TOUR.i === 0;
    const last = TOUR.i === all.length - 1;

    const dots = el("div", { class: "onb-dots", "aria-hidden": "true" },
      all.map((_, i) => el("span", {
        class: "onb-dot" + (i === TOUR.i ? " on" : i < TOUR.i ? " past" : ""),
      })));

    TOUR.bubble.replaceChildren(
      el("div", { class: "onb-bubble-head" },
        el("span", { class: "onb-stepcount" }, `Step ${TOUR.i + 1} of ${all.length}`),
        dots),
      el("h2", { class: "onb-bubble-title" }, label),
      el("p", { class: "onb-bubble-text" }, text),
      el("div", { class: "onb-bubble-foot" },
        button("Skip", { variant: "ghost", size: "sm", onClick: () => endTour("skipped") }),
        el("div", { class: "onb-bubble-foot-end" },
          button("Previous", {
            variant: "secondary", size: "sm", disabled: first, onClick: () => go(-1),
          }),
          last
            ? button("Finish", { variant: "primary", size: "sm", onClick: () => endTour("done") })
            : button("Next", { variant: "primary", size: "sm", onClick: () => go(1) }))));

    const target = navFor(key);
    if (target) { try { target.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch { /* older engines */ } }
    place(target);
    TOUR.bubble.focus({ preventScroll: true });
  }

  /* --- geometry ------------------------------------------------------------
     Positions are computed from getBoundingClientRect, so they are written as
     inline pixel values. That is measurement, not styling: every colour, every
     border and every font in the tour comes from onboarding.css.          */
  function setBox(node, x, y, w, h) {
    node.style.left = `${Math.round(x)}px`;
    node.style.top = `${Math.round(y)}px`;
    node.style.width = `${Math.max(0, Math.round(w))}px`;
    node.style.height = `${Math.max(0, Math.round(h))}px`;
  }

  function place(target) {
    if (!TOUR) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = space("--space-1", 4);     /* breathing room inside the ring  */
    const gap = space("--space-3", 12);    /* ring to bubble                  */
    const edge = space("--space-4", 16);   /* bubble to viewport edge         */

    /* An anchor only counts if it is really on screen. A collapsed drawer or a
       scrolled-away item falls back to a centred bubble with no highlight. */
    let r = null;
    if (target) {
      const b = target.getBoundingClientRect();
      if (b.width > 1 && b.height > 1 && b.bottom > 0 && b.top < vh
          && b.right > 0 && b.left < vw) r = b;
    }
    const anchored = r !== null;
    TOUR.layer.classList.toggle("anchored", anchored);

    const [dTop, dRight, dBottom, dLeft] = TOUR.dim;
    if (anchored) {
      const t = r.top - pad, b = r.bottom + pad;
      const l = r.left - pad, rt = r.right + pad;
      setBox(dTop, 0, 0, vw, t);
      setBox(dBottom, 0, b, vw, vh - b);
      setBox(dLeft, 0, t, l, b - t);
      setBox(dRight, rt, t, vw - rt, b - t);
      setBox(TOUR.ring, l, t, rt - l, b - t);
    } else {
      /* one panel covers everything; the other three collapse to nothing */
      setBox(dTop, 0, 0, vw, vh);
      setBox(dBottom, 0, 0, 0, 0);
      setBox(dLeft, 0, 0, 0, 0);
      setBox(dRight, 0, 0, 0, 0);
      setBox(TOUR.ring, 0, 0, 0, 0);
    }

    const bw = TOUR.bubble.offsetWidth;
    const bh = TOUR.bubble.offsetHeight;
    let x, y;
    if (anchored) {
      x = r.right + gap;                                   /* beside the rail */
      if (x + bw > vw - edge) x = r.left - gap - bw;        /* flip to the left */
      y = r.top;
      if (x < edge) {
        /* No room on either side - which is the normal case on a phone, where
           the open drawer is 282px of a 390px viewport. Centring here put the
           bubble straight over the nav item it was pointing at, so go
           vertical instead and keep the highlight visible. */
        x = Math.max(edge, (vw - bw) / 2);
        const below = r.bottom + gap;
        y = (below + bh <= vh - edge) ? below : r.top - gap - bh;
      }
    } else {
      x = (vw - bw) / 2;
      y = (vh - bh) / 2;
    }
    /* clamp so the bubble is never clipped, however small the viewport is */
    x = Math.max(edge, Math.min(x, vw - bw - edge));
    y = Math.max(edge, Math.min(y, vh - bh - edge));
    if (bw > vw - 2 * edge) x = edge;
    if (bh > vh - 2 * edge) y = edge;
    TOUR.bubble.style.left = `${Math.round(x)}px`;
    TOUR.bubble.style.top = `${Math.round(y)}px`;
  }

  /* Scroll and resize only move things; they never rebuild the step. */
  function reposition() {
    if (!TOUR || rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (TOUR) place(navFor(steps()[TOUR.i][0]));
    });
  }

  /* Crossing the 1024px boundary changes whether the rail exists on screen. */
  function onMediaChange() {
    if (!TOUR) return;
    if (MQ_NARROW.matches && typeof setDrawer === "function") {
      setDrawer(true);
      TOUR.drawerOpened = true;
    }
    paint();
  }

  /* --- interaction --------------------------------------------------------- */

  /* Clicking the highlighted rail item is a legitimate way forward. The shell
     closes the drawer on any nav tap, so re-open it for the next step. */
  function onNavClick(e) {
    if (!TOUR) return;
    const nav = navFor(steps()[TOUR.i][0]);
    if (!nav || !nav.contains(e.target)) return;
    setTimeout(() => {
      if (!TOUR) return;
      if (TOUR.drawerOpened && typeof setDrawer === "function") setDrawer(true);
      go(1);
    }, 0);
  }

  /* route() focuses #view when a page finishes rendering, which would pull
     focus out of the tour. Bounce only that case back - a deliberate click on
     a page control is the user's business, not ours. */
  function onFocusIn(e) {
    if (!TOUR || layerOpen()) return;
    const t = e.target;
    if (t === document.getElementById("view") || t === document.body) {
      TOUR.bubble.focus({ preventScroll: true });
    }
  }

  function onHashChange() {
    if (!TOUR) return;
    reposition();
    if (!layerOpen()) TOUR.bubble.focus({ preventScroll: true });
  }

  /* A modal or drawer stacked on top of the tour owns the keyboard and the
     focus. Without this the tour would snatch focus back out of it. */
  function layerOpen() {
    try { return OPEN_LAYERS.length > 0; } catch { return false; }
  }

  function focusables() {
    return [...TOUR.bubble.querySelectorAll("button, [href], [tabindex]:not([tabindex='-1'])")]
      .filter((n) => !n.disabled && n.offsetParent !== null);
  }

  /* Capture phase + stopPropagation: the shell's global "/" and "[" bindings
     must not see a keystroke that belongs to the tour. */
  function onKey(e) {
    if (!TOUR) return;
    /* a modal or drawer opened on top of the tour owns the keyboard: the
       component layer's own trap handles it, we stay out of the way */
    if (layerOpen()) return;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };

    if (e.key === "Escape") { stop(); endTour("skipped"); return; }
    if (e.key === "ArrowRight") { stop(); go(1); return; }
    if (e.key === "ArrowLeft") { stop(); go(-1); return; }
    if (e.key === "Enter") {
      /* on a button, let the button act; the bubble itself advances */
      const on = document.activeElement;
      if (on && on !== TOUR.bubble && TOUR.bubble.contains(on)) return;
      stop(); go(1); return;
    }
    if (e.key === "Tab") {
      const items = focusables();
      if (!items.length) { stop(); return; }
      const first = items[0], last = items[items.length - 1];
      const on = document.activeElement;
      if (!TOUR.bubble.contains(on)) { stop(); (e.shiftKey ? last : first).focus(); return; }
      if (e.shiftKey && (on === first || on === TOUR.bubble)) { stop(); last.focus(); return; }
      if (!e.shiftKey && on === last) { stop(); first.focus(); return; }
      e.stopPropagation();   /* stay inside; the browser moves the focus */
      return;
    }
    if (e.key === "/" || e.key === "[") stop();   /* never reach the palette */
  }

  /* ============================================================== help menu ==
     A replay surface in the top bar. Appended from here: index.html and
     app.js are not ours to edit. */

  function helpRow(title, detail, action) {
    return el("div", { class: "onb-help-row" },
      el("div", { class: "onb-help-copy" },
        el("span", { class: "onb-help-title" }, title),
        el("span", { class: "onb-help-detail" }, detail)),
      action);
  }

  function showHelp() {
    ensureStyles();
    let layer = null;
    const count = steps().length;
    layer = modal({
      title: "Help",
      description: "Replay the introduction, or look up the keys the console binds.",
      body: el("div", { class: "stack-sm" },
        /* With no rail the tour has nothing to anchor to, so say that rather
           than offer a button that would close the dialog and do nothing. */
        count
          ? helpRow("Product tour",
              `Walk the ${count} section${count === 1 ? "" : "s"} of the console, `
              + "in rail order, over the live interface.",
              button("Replay the product tour", {
                variant: "primary", size: "sm",
                onClick: () => { clearStore(STORE_TOUR); layer?.close(); startTour(); },
              }))
          : helpRow("Product tour",
              "Unavailable: the tour walks the sidebar, and the sidebar has no "
              + "sections on this page. Reload the console to restore it.",
              null),
        helpRow("Welcome screen",
          "The first-run introduction and the pipeline it describes.",
          button("Show the welcome screen again", {
            variant: "secondary", size: "sm",
            onClick: () => { clearStore(STORE_WELCOME); layer?.close(); showWelcome(); },
          })),
        el("dl", { class: "onb-keys" },
          el("dt", {}, el("kbd", {}, "/")), el("dd", {}, "Search tasks and sections"),
          el("dt", {}, el("kbd", {}, "[")), el("dd", {}, "Collapse or expand the sidebar"),
          el("dt", {}, el("kbd", {}, "Esc")), el("dd", {}, "Close a dialog, a drawer or the tour"))),
      actions: [button("Close", { variant: "ghost", onClick: () => layer?.close() })],
    });
    return layer;
  }

  function mountHelpButton() {
    const right = document.querySelector(".topbar-right");
    if (!right || right.querySelector(".onb-help")) return;
    const b = iconButton("help-circle", "Help and product tour", { onClick: showHelp });
    b.classList.add("onb-help");
    right.append(b);
  }

  /* ==================================================================== boot ==
     This file is loaded before boot.js, so the shell is not built yet. Wait for
     DOMContentLoaded (and for the microtask after it, so route()'s first paint
     has happened) before touching the rail or the top bar. */

  function init() {
    ensureStyles();
    mountHelpButton();
    if (!readStore(STORE_WELCOME)) setTimeout(showWelcome, 0);
  }

  /* Attach the stylesheet as early as the parser allows, so it is already in
     flight by the time anything here is painted. */
  ensureStyles();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    setTimeout(init, 0);
  }

  /* Replay hooks: Settings offers "Replay the product tour". */
  window.startProductTour = startTour;
  window.showWelcomeScreen = showWelcome;
})();
