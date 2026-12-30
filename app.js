(function () {
  "use strict";

  var DATA = JSON.parse(document.getElementById("feed-data").textContent);
  var OVERRIDE = window.__FEED_OVERRIDE || {};
  var params = new URLSearchParams(window.location.search);
  var COND = String(OVERRIDE.cond || params.get("cond") || "").toUpperCase();
  var PID = String(OVERRIDE.pid || params.get("pid") || "").slice(0, 64);
  var DEBUG = Boolean(OVERRIDE.debug) || params.get("debug") === "1";
  var QUALTRICS_ORIGIN = "";
  var requestedOrigin = String(params.get("origin") || "");
  // Messages go only to the Qualtrics survey, never to every page (no wildcard target)
  var TARGET_ORIGIN = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.qualtrics\.com$/i.test(requestedOrigin)
    ? requestedOrigin : QUALTRICS_ORIGIN;
  var ONLY_POST = String(params.get("post") || "");      // single-post view for the survey questions
  var STATIC = params.get("static") === "1";             // static view: nothing is logged or sent
  var VALID = { A: true, B: true, C: true };
  var T0 = performance.now();
  var events = [];
  var openPanel = null;
  var summarySent = false;
  window.__feedEvents = events;

  // Custom icons designed for this study (not the EU Code of Practice icons)
  var ICONS = {
    ai_generated: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z"/><path d="M19 15l.9 2.3 2.1.7-2.1.8L19 21l-.9-2.2-2.1-.8 2.1-.7z"/></svg>',
    ai_modified: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
    help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M9.2 9a3 3 0 1 1 4.3 2.7c-.9.4-1.5 1.1-1.5 2.1v.4"/><circle cx="12" cy="18.2" r="1" fill="currentColor" stroke="none"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="6.5" r="1.3" fill="currentColor" stroke="none"/><path d="M12 11v8"/></svg>'
  };

  function now() { return Math.round(performance.now() - T0); }

  function log(type, postId, detail) {
    var entry = {
      source: "ai-disclosure-feed", v: 1, type: type, cond: COND, pid: PID,
      post_id: postId || null, t: now(), detail: detail || {}
    };
    if (STATIC) { return entry; }
    events.push(entry);
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage(entry, TARGET_ORIGIN); } catch (err) { /* ignore */ }
    }
    if (DEBUG) { showDebug(entry); }
    return entry;
  }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    if (text !== undefined && text !== null) { node.textContent = text; }
    return node;
  }

  /* ---------------- Debug view (only with ?debug=1) ---------------- */
  var debugBox = null;
  function showDebug(entry) {
    if (!debugBox) {
      debugBox = el("div", { "class": "debug-log", "aria-hidden": "true" });
      document.body.appendChild(debugBox);
    }
    var line = entry.t + "ms  " + entry.type + (entry.post_id ? "  " + entry.post_id : "") +
      (Object.keys(entry.detail).length ? "  " + JSON.stringify(entry.detail) : "");
    debugBox.textContent = ("cond=" + COND + "\n" + line + "\n" +
      debugBox.textContent.split("\n").slice(1, 40).join("\n")).trim();
  }

  /* ---------------- Condition A: visible label + help ---------------- */
  function renderLabel(post) {
    var wrap = el("div", { "class": "ai-label", "data-kind": post.category });
    var row = el("div", { "class": "ai-label__row" });
    var icon = el("span", { "class": "ai-label__icon", "aria-hidden": "true" });
    icon.innerHTML = ICONS[post.category] || "";
    var text = el("span", { "class": "ai-label__text" }, post.label_text);
    var tipId = "help-" + post.post_id;
    var button = el("button", {
      type: "button", "class": "ai-label__help", "aria-expanded": "false",
      "aria-controls": tipId, "aria-label": DATA.ui.help_button_label + " " + post.label_text
    });
    button.innerHTML = ICONS.help;
    var tip = el("p", { id: tipId, "class": "ai-label__tip", hidden: "" },
      (DATA.ui.help_text[post.category] || "") + " " + DATA.ui.no_label_note);

    function setOpen(open, method) {
      if (open === !tip.hidden) { return; }
      tip.hidden = !open;
      button.setAttribute("aria-expanded", open ? "true" : "false");
      log(open ? "label_help_open" : "label_help_close", post.post_id, { method: method });
    }
    button.addEventListener("click", function () { setOpen(tip.hidden, "button"); });
    button.addEventListener("keydown", function (event) {
      if (event.key === "Escape") { setOpen(false, "escape"); }
    });
    row.addEventListener("mouseenter", function () { log("label_hover", post.post_id, {}); });

    row.appendChild(icon);
    row.appendChild(text);
    row.appendChild(button);
    wrap.appendChild(row);
    wrap.appendChild(tip);
    return wrap;
  }

  /* ---------------- Condition B: pin + on-demand panel ---------------- */
  function addPin(post, media) {
    var panelId = "panel-" + post.post_id;
    var titleId = panelId + "-title";
    var pin = el("button", {
      type: "button", "class": "cr-pin", "aria-expanded": "false",
      "aria-controls": panelId, "aria-label": DATA.ui.pin_label
    });
    pin.innerHTML = ICONS.pin;

    var panel = el("section", {
      id: panelId, "class": "cr-panel", role: "dialog", "aria-modal": "false",
      "aria-labelledby": titleId, tabindex: "-1", hidden: ""
    });
    panel.appendChild(el("h2", { id: titleId, "class": "cr-panel__title" }, DATA.ui.panel_title));
    var list = el("dl", { "class": "cr-panel__fields" });
    Object.keys(post.panel.fields).forEach(function (key) {
      list.appendChild(el("dt", {}, key));
      list.appendChild(el("dd", {}, post.panel.fields[key]));
    });
    panel.appendChild(list);
    panel.appendChild(el("p", { "class": "cr-panel__note" }, post.panel.origin_note));
    panel.appendChild(el("p", { "class": "cr-panel__note" }, DATA.ui.no_label_note));
    panel.appendChild(el("p", { "class": "cr-panel__notice" }, post.panel.illustrative_notice));
    var closeButton = el("button", { type: "button", "class": "cr-panel__close" }, DATA.ui.close);
    panel.appendChild(closeButton);

    var openedAt = null;
    var control = {
      isOpen: function () { return !panel.hidden; },
      open: function (trigger) {
        if (openPanel && openPanel !== control) { openPanel.close("other_panel_opened", false); }
        panel.hidden = false;
        pin.setAttribute("aria-expanded", "true");
        openedAt = performance.now();
        openPanel = control;
        panel.focus();
        log("panel_open", post.post_id, { trigger: trigger });
      },
      close: function (method, returnFocus) {
        if (panel.hidden) { return; }
        panel.hidden = true;
        pin.setAttribute("aria-expanded", "false");
        var duration = Math.round(performance.now() - openedAt);
        if (openPanel === control) { openPanel = null; }
        log("panel_close", post.post_id, { method: method, panel_open_duration_ms: duration });
        if (returnFocus) { pin.focus(); }
      },
      contains: function (node) { return panel.contains(node) || pin.contains(node); }
    };

    pin.addEventListener("click", function (event) {
      var trigger = event.detail === 0 ? "keyboard" : "pointer";
      log("pin_click", post.post_id, { trigger: trigger });
      if (control.isOpen()) { control.close("pin", false); } else { control.open(trigger); }
    });
    pin.addEventListener("mouseenter", function () { log("pin_hover", post.post_id, {}); });
    closeButton.addEventListener("click", function () { control.close("close_button", true); });
    panel.addEventListener("keydown", function (event) {
      if (event.key === "Escape") { event.stopPropagation(); control.close("escape", true); }
    });

    media.appendChild(pin);
    media.appendChild(panel);
  }

  document.addEventListener("click", function (event) {
    if (openPanel && !openPanel.contains(event.target)) { openPanel.close("outside", false); }
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && openPanel) { openPanel.close("escape", true); }
  });

  /* ---------------- Feed rendering (identical in all conditions) ---------------- */
  function renderPost(post, index) {
    var article = el("article", {
      "class": "post", id: "post-" + post.post_id, "data-post-id": post.post_id,
      "aria-labelledby": "handle-" + post.post_id
    });
    var header = el("div", { "class": "post__header" });
    var avatar = el("span", { "class": "post__avatar", "aria-hidden": "true" },
      post.handle.charAt(0).toUpperCase());
    avatar.style.background = post.avatar_colour;
    var who = el("div", {});
    who.appendChild(el("div", { "class": "post__handle", id: "handle-" + post.post_id }, post.handle));
    who.appendChild(el("div", { "class": "post__time" }, post.time));
    header.appendChild(avatar);
    header.appendChild(who);
    article.appendChild(header);

    var media = el("div", { "class": "post__media" });
    media.appendChild(el("img", {
      src: post.image_file, alt: post.alt_text, width: String(DATA.image_size_px),
      height: String(DATA.image_size_px), loading: index < 2 ? "eager" : "lazy", decoding: "async"
    }));
    article.appendChild(media);

    if (post.category !== "human_created") {
      if (COND === "A") { article.appendChild(renderLabel(post)); }
      if (COND === "B" && post.panel) { addPin(post, media); }
    }

    var actions = el("div", { "class": "post__actions" });
    actions.appendChild(el("span", {}, post.likes + " likes"));
    actions.appendChild(el("span", {}, post.comments + " comments"));
    article.appendChild(actions);

    var caption = el("p", { "class": "post__caption" });
    caption.appendChild(el("strong", {}, post.handle));
    caption.appendChild(document.createTextNode(post.caption));
    article.appendChild(caption);
    return article;
  }

  /* ---------------- Viewing, scrolling and summary ---------------- */
  var viewStarts = {};
  var dwell = {};
  function endView(id) {
    if (viewStarts[id] === undefined) { return; }
    var ms = Math.round(performance.now() - viewStarts[id]);
    delete viewStarts[id];
    dwell[id] = (dwell[id] || 0) + ms;
    log("post_view", id, { dwell_ms: ms });
  }

  function trackViews(feed) {
    if (!("IntersectionObserver" in window)) { return; }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var id = entry.target.getAttribute("data-post-id");
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
          if (viewStarts[id] === undefined) { viewStarts[id] = performance.now(); }
        } else {
          endView(id);
        }
      });
    }, { threshold: [0, 0.5, 1] });
    Array.prototype.forEach.call(feed.querySelectorAll(".post"), function (node) { observer.observe(node); });

    var end = document.getElementById("feed-end");
    var endObserver = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { log("feed_end_reached", null, {}); endObserver.disconnect(); }
    });
    endObserver.observe(end);
  }

  var maxScroll = 0;
  var milestones = [25, 50, 75, 100];
  function trackScroll() {
    var doc = document.documentElement;
    var depth = Math.min(100, Math.round(100 * (window.scrollY + window.innerHeight) / doc.scrollHeight));
    if (depth > maxScroll) {
      maxScroll = depth;
      while (milestones.length && depth >= milestones[0]) {
        log("scroll_depth", null, { percent: milestones.shift() });
      }
    }
  }

  function buildSummary(reason, final) {
    var dwellNow = {};
    Object.keys(dwell).forEach(function (k) { dwellNow[k] = dwell[k]; });
    Object.keys(viewStarts).forEach(function (k) {
      dwellNow[k] = (dwellNow[k] || 0) + Math.round(performance.now() - viewStarts[k]);
    });
    var counts = {};
    var panelMs = 0;
    events.forEach(function (e) {
      if (e.type === "summary") { return; }
      counts[e.type] = (counts[e.type] || 0) + 1;
      if (e.type === "panel_close") { panelMs += e.detail.panel_open_duration_ms || 0; }
    });
    return {
      reason: reason, final: final, counts: counts, posts_viewed: Object.keys(dwellNow).length,
      total_dwell_ms: Object.keys(dwellNow).reduce(function (s, k) { return s + dwellNow[k]; }, 0),
      dwell_ms_by_post: dwellNow, panel_open_total_ms: panelMs, max_scroll_percent: maxScroll
    };
  }

  function sendSummary(reason) {
    if (summarySent) { return; }
    summarySent = true;
    if (openPanel) { openPanel.close("page_exit", false); }
    Object.keys(viewStarts).forEach(endView);
    log("summary", null, buildSummary(reason, true));
  }

  // A running summary every 10 s, so the survey keeps a recent copy even if the final one is lost
  setInterval(function () {
    if (!STATIC && !summarySent && VALID[COND]) { log("summary", null, buildSummary("interval", false)); }
  }, 10000);

  window.addEventListener("message", function (event) {
    if (event.origin !== TARGET_ORIGIN) { return; }
    if (event.data && event.data.type === "request_summary") { sendSummary("requested"); }
  });
  window.addEventListener("pagehide", function () { sendSummary("pagehide"); });

  /* ---------------- Start ---------------- */
  var feed = document.getElementById("feed");
  if (!VALID[COND]) {
    feed.appendChild(el("p", { "class": "notice-error", role: "alert" }, DATA.ui.missing_condition));
    log("condition_error", null, { received: COND });
    return;
  }
  feed.setAttribute("aria-label", DATA.ui.feed_label);
  if (ONLY_POST) {
    // Single post exactly as it appeared in this condition (used in the survey's image-origin questions)
    DATA.posts.filter(function (p) { return p.post_id === ONLY_POST; })
      .forEach(function (post) { feed.appendChild(renderPost(post, 0)); });
    return;
  }
  DATA.posts.forEach(function (post, index) { feed.appendChild(renderPost(post, index)); });

  var end = el("section", { "class": "feed-end", id: "feed-end" });
  end.appendChild(el("h2", {}, DATA.ui.end_title));
  end.appendChild(el("p", {}, DATA.ui.end_text));
  feed.appendChild(end);

  log("feed_loaded", null, {
    n_posts: DATA.posts.length, viewport_w: window.innerWidth, viewport_h: window.innerHeight,
    embedded: window.parent !== window
  });
  trackViews(feed);
  window.addEventListener("scroll", trackScroll, { passive: true });
  trackScroll();
})();
