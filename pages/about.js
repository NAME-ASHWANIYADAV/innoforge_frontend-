/* INNOFORGE console - Submission page.
   Uses the shell (app.js) and the component system (components.js).
   Data contract: docs/CONSOLE_DATA.md - render only fields listed there.

   The page serves three whitelisted repository documents through /api/doc.
   It holds no numbers of its own: every figure a reader sees here is text
   the markdown file already contained. */
"use strict";

const ABOUT_DOCS = [
  ["submission", "Submission note"],
  ["readme", "README"],
  ["architecture", "Architecture"],
];

VIEWS.about = async (root, arg) => {
  const which = ABOUT_DOCS.some(([k]) => k === arg) ? arg : "submission";

  /* Built on the component system like every other page: the hand-rolled
     .view-tabs markup this page used marked its active tab by colour alone
     and carried no aria-current, so a screen reader could not tell which
     document was open. tabs() handles selection, counts and arrow keys. */
  const bar = tabs(ABOUT_DOCS, {
    value: which,
    ariaLabel: "Repository documents",
    onChange: (k) => { location.hash = `#/about/${k}`; },
  });

  const body = el("div", {}, loadingSkeleton({ rows: 6 }));
  root.replaceChildren(bar, body);

  let d;
  try {
    d = await fetchJSON(`/api/doc?name=${encodeURIComponent(which)}`);
  } catch (err) {
    body.replaceChildren(errorState(
      "That document could not be read",
      err.message,
      () => rerender()));
    return;
  }

  body.replaceChildren(
    sectionHeader(ABOUT_DOCS.find(([k]) => k === which)[1], {
      description: "Served from the repository file, not retyped.",
      actions: [copyBtn(d.path)],
    }),
    el("div", { class: "about-path" }, cmdRow(d.path)),
    el("div", { class: "card" },
      el("div", { class: "md", html: renderMarkdown(d.content) })));
};
