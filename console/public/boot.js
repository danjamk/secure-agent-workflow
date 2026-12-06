/*
 * Startup guard (#202). A classic script, loaded before app.js, so it runs even
 * when app.js fails to load or throws. If the page hasn't rendered within
 * 6 seconds, or an error fires first, it draws a plain "The console didn't
 * start" panel into #app, so a device without a console (an iPad) shows why.
 * app.js calls ocBoot.ready() after its first render, which cancels the timer
 * and stops the guard. Every URL is relative to the page (ADR-012).
 */
(function () {
  "use strict";
  var TIMEOUT_MS = 6000;
  var done = false;
  var shown = false;
  var timer = null;

  function root() {
    return document.getElementById("app") || document.body;
  }

  function el(tag, text, css) {
    var node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (css) for (var k in css) node.style[k] = css[k];
    return node;
  }

  var boot = {
    /** Where Reload and Reset go; tests replace it. */
    navigate: function (url) {
      window.location.assign(url);
    },
    reload: function () {
      var url = new URL(window.location.href);
      url.searchParams.set("r", String(Date.now()));
      boot.navigate(url.toString());
    },
    /** Removes this origin's localStorage keys that start with "oc.", then reloads. */
    reset: function () {
      try {
        var keys = [];
        for (var i = 0; i < window.localStorage.length; i++) {
          var key = window.localStorage.key(i);
          if (key !== null && key.indexOf("oc.") === 0) keys.push(key);
        }
        for (var j = 0; j < keys.length; j++) window.localStorage.removeItem(keys[j]);
      } catch (e) {
        // Storage blocked: reloading is still worth doing.
      }
      boot.reload();
    },
    /** app.js calls this once its first render is done. */
    ready: function () {
      done = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
    show: function (message) {
      if (done || shown) return;
      shown = true;
      var version = el("dd", "unknown");
      var panel = el("section", undefined, { maxWidth: "40rem", margin: "2rem auto", padding: "1rem", fontFamily: "system-ui, sans-serif", lineHeight: "1.4" });
      panel.setAttribute("role", "alert");
      panel.setAttribute("data-boot-panel", "");
      panel.appendChild(el("h1", "The console didn't start", { fontSize: "1.25rem" }));
      var list = el("dl");
      var rows = [["Error", el("dd", message)], ["Build", version], ["Browser", el("dd", navigator.userAgent)]];
      for (var i = 0; i < rows.length; i++) {
        list.appendChild(el("dt", rows[i][0], { fontWeight: "600", marginTop: "0.5rem" }));
        rows[i][1].style.margin = "0";
        rows[i][1].style.overflowWrap = "anywhere";
        list.appendChild(rows[i][1]);
      }
      panel.appendChild(list);
      var buttons = el("p", undefined, { marginTop: "1rem" });
      var reload = el("button", "Reload", { font: "inherit", padding: "0.5rem 1rem", marginRight: "0.5rem" });
      reload.type = "button";
      reload.addEventListener("click", boot.reload);
      var reset = el("button", "Reset this device", { font: "inherit", padding: "0.5rem 1rem" });
      reset.type = "button";
      reset.addEventListener("click", boot.reset);
      buttons.appendChild(reload);
      buttons.appendChild(reset);
      panel.appendChild(buttons);
      root().replaceChildren(panel);
      try {
        fetch("version.json", { cache: "no-store" })
          .then(function (res) {
            return res.ok ? res.json() : null;
          })
          .then(function (body) {
            if (body && typeof body.version === "string" && body.version.trim() !== "") version.textContent = body.version.trim();
          })
          .catch(function () {});
      } catch (e) {
        // No fetch: the build stays "unknown".
      }
    },
  };
  window.ocBoot = boot;

  function describe(value) {
    if (value && typeof value === "object" && typeof value.message === "string") return value.message;
    return value === undefined || value === null ? "unknown error" : String(value);
  }

  // Capture, so a script or stylesheet that fails to load is seen too.
  window.addEventListener(
    "error",
    function (event) {
      var target = event.target;
      if (target && target !== window && target.tagName) {
        boot.show("could not load " + (target.getAttribute("src") || target.getAttribute("href") || target.tagName));
      } else {
        boot.show(describe(event.error || event.message));
      }
    },
    true,
  );
  window.addEventListener("unhandledrejection", function (event) {
    boot.show(describe(event.reason));
  });
  timer = setTimeout(function () {
    boot.show("timed out");
  }, TIMEOUT_MS);
})();
