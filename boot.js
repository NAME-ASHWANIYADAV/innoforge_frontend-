/* INNOFORGE console - boot. Loaded last: every page module has
   registered its VIEWS entry by the time the first route() runs. */
"use strict";

/* ---------- boot ---------- */
buildRail();
watchTables(document.getElementById("pageBody"));
document.getElementById("searchTrigger").addEventListener("click", openPalette);
route();
railTick();
