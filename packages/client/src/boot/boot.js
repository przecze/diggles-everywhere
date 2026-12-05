// The page's first script, before the game's own (index.html loads this as a plain script, not a module, so it runs at
// once and in browsers where the game's modules don't; vite.config's classicScripts() makes it a file under assets/
// with its hash, as the rest). A file and not inline: the Content-Security-Policy allows no inline script (2026-11-25).
// Old-browser JavaScript on purpose: it must run where the game itself may not.

// The splash's loading picture is shown once it is in (it was an inline onload, which the policy forbids). This
// script runs right after the picture's tag, so the picture may be in already.
(function () {
  var art = document.getElementById("splashArt");
  if (!art) return;
  var shown = function () { art.style.visibility = "visible"; };
  art.addEventListener("load", shown);
  if (art.complete && art.naturalWidth) shown();
})();
// A start that never finishes (a script or file that failed to load: the network, a deploy
// meanwhile) left the splash or the loading bar up for ever. After a minute: say so, with a way out,
// and tell the server what went wrong on the way (feedback/telemetry.jsonl, client "stuck"): a browser
// we can't watch (a console's) otherwise just hangs with nothing for us to read.
(function () {
  var waited = 0, box = null, errors = [], told = false;
  // Its box is built here, styled in code (the page's policy allows no style attribute in HTML, and style.css may be
  // what failed to load).
  var BUTTON = "font:16px Georgia,serif;padding:8px 18px";
  function el(parent, tag, css, text) {
    var e = parent.appendChild(document.createElement(tag));
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }
  function note(what) { if (errors.length < 20) errors.push(String(what).slice(0, 300)); }
  window.addEventListener("error", function (e) {
    var t = e.target;
    note(t && t !== window && (t.src || t.href) ? "failed to load " + (t.src || t.href) : (e.message || "error") + " at " + (e.filename || "?") + ":" + (e.lineno || "?"));
  }, true);
  window.addEventListener("unhandledrejection", function (e) { note("rejection: " + (e.reason && (e.reason.stack || e.reason.message) || e.reason)); });
  function tell() {
    if (told) return;
    told = true;
    try {
      fetch("/__telemetry", { method: "POST", body: JSON.stringify({ client: "stuck", at: new Date().toISOString(), ua: navigator.userAgent, url: location.href, errors: errors, splash: (document.getElementById("splash") || {}).textContent }) });
    } catch (e) {}
  }
  setInterval(function () {
    var loading = document.getElementById("splash");
    waited = loading ? waited + 5 : 0;
    if (!loading && box) { box.remove(); box = null; }
    if (waited < 60 || box) return;
    tell();
    box = document.createElement("div");
    box.style.cssText = "position:fixed;left:50%;bottom:10%;transform:translateX(-50%);z-index:100;background:#2a1d10;color:#f0e0b0;border:2px solid #b08a40;padding:12px 16px;font:16px Georgia,serif;text-align:center;max-width:90vw";
    el(box, "div", "", "The game is taking too long to load.");
    var b = [el(box, "button", BUTTON + ";margin:10px 6px 0", "Reload"), el(box, "button", BUTTON + ";margin:10px 6px 0", "Main menu")];
    if (errors.length) el(box, "div", "", errors[0]);
    b[0].onclick = function () { location.reload(); };
    b[1].onclick = function () { location.hash = "#menu"; location.reload(); };
    document.body.appendChild(box);
  }, 5000);
})();
