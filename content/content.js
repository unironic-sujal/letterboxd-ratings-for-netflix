/**
 * content.js — Letterboxd Ratings for Netflix
 *
 * Netflix cards (logged in):
 *   <div class="title-card">
 *     <a href="/watch/70131314?tctx=…" aria-label="Inception">
 *       <div class="boxart-container"> <img class="boxart-image">
 *
 * Current member home (2026 redesign):
 *   <a href="/browse?jbv=70131314" aria-label="Inception" data-uia="standard-card">
 *     <div> <img>
 *
 * Catalogue pages shown to logged-out visitors:
 *   <a href="…/title/70131314" data-uia="titleId-70131314" aria-label="Go to Inception">
 *
 * Cards only give a video id and a title. The background worker reads the
 * title's public Netflix page to learn whether it is a movie and its year,
 * then matches it on TMDB and accepts a Letterboxd page only if it is that
 * film. Shows get no badge.
 */

// ── Global guard: suppress "Extension context invalidated" errors ──────────
window.addEventListener("unhandledrejection", (event) => {
  const msg = event.reason?.message ?? String(event.reason ?? "");
  if (
    msg.includes("Extension context invalidated") ||
    msg.includes("Could not establish connection") ||
    msg.includes("receiving end does not exist")
  ) {
    event.preventDefault();
  }
}, { capture: true });

(() => {
  const KEY_ATTR = "lbnfKey"; // host.dataset.lbnfKey = video id being shown
  const STATE_ATTR = "lbnfState";
  const CARD_SEL = '.title-card, a[data-uia^="titleId-"], a[data-uia$="-card"][href*="jbv="]';
  // Hover preview / "More info" pop-up: classes in the older layout,
  // data-uia="modal-motion-container-MINI_MODAL | …DETAIL_MODAL" now
  const PREVIEW_SEL = '.previewModal--container, [data-uia^="modal-motion-container-"]';
  let dead = false;

  // ── Settings ────────────────────────────────────────────────────────────

  let settings = {
    enabled:       true,
    showBadge:     true,
    showHoverCard: true,
    minRating:     0,
  };

  chrome.storage.local.get("lbnf_settings", (result) => {
    settings = { ...settings, ...(result?.lbnf_settings ?? {}) };
    applyAllSettings();
    scan();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (!changes["lbnf_settings"]) return;
    const wasEnabled = settings.enabled;
    settings = { ...settings, ...(changes["lbnf_settings"].newValue ?? {}) };
    applyAllSettings();
    if (settings.enabled && !wasEnabled) scan();
  });

  function badgeVisible(rating) {
    if (!settings.enabled || !settings.showBadge) return false;
    return !(settings.minRating > 0 && rating < settings.minRating);
  }

  function applyAllSettings() {
    document.querySelectorAll(".kym-badge").forEach((badge) => {
      badge.style.display = badgeVisible(parseFloat(badge.dataset.rating ?? "0")) ? "" : "none";
    });
    if (!settings.enabled || !settings.showHoverCard) removeHoverCard();
  }

  // ── Messaging ───────────────────────────────────────────────────────────

  async function msg(payload) {
    if (dead) return null;
    if (!chrome?.runtime?.id) { dead = true; return null; }
    try {
      return await chrome.runtime.sendMessage(payload);
    } catch (err) {
      if (String(err?.message).includes("context invalidated")) dead = true;
      return null;
    }
  }

  // ── Utilities ───────────────────────────────────────────────────────────

  const fmtCount = (n) => {
    if (!n || isNaN(n)) return "";
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return Math.round(n / 1e3) + "K";
    return String(n);
  };
  const fmtR = (r) => Number(r).toFixed(2);
  const tierOf = (r) => (r >= 4 ? "green" : r >= 3 ? "orange" : r >= 2 ? "amber" : "red");
  const esc  = (s) => String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function starBar(rating) {
    let h = "";
    for (let i = 1; i <= 5; i++) {
      const f = Math.min(1, Math.max(0, rating - (i - 1)));
      const cls = f >= 0.75 ? "full" : f >= 0.25 ? "half" : "empty";
      h += `<span class="kym-star kym-star-${cls}">★</span>`;
    }
    return h;
  }

  /** Netflix video id from a /watch/{id} or /title/{id} link. */
  function idFromHref(href) {
    return href?.match(/\/(?:watch|title)\/(\d+)/)?.[1] ?? null;
  }

  /** Netflix tracks each card with JSON in data-ui-tracking-context ("video_id":…). */
  function idFromTracking(el) {
    // Inside the element only: rows carry tracking data of their own
    const sel = "[data-ui-tracking-context]";
    const ctx = (el?.matches(sel) ? el : el?.querySelector(sel))?.getAttribute("data-ui-tracking-context");
    if (!ctx) return null;
    try { return decodeURIComponent(ctx).match(/"video_id":(\d+)/)?.[1] ?? null; }
    catch { return null; }
  }

  // ── Card discovery ──────────────────────────────────────────────────────

  function describeCard(card) {
    // Current member home (2026): <a href="/browse?jbv=82134625" aria-label="…"
    //   data-uia="standard-card | progress-card | ranked-card"> … <div><img>
    if (card.matches('a[href*="jbv="]')) {
      let id = null;
      try { id = new URL(card.getAttribute("href"), location.origin).searchParams.get("jbv"); } catch { /* bad href */ }
      const img = card.querySelector("img");
      if (!/^\d+$/.test(id ?? "") || !img?.parentElement) return null;
      return { card, host: img.parentElement, id, title: (card.getAttribute("aria-label") ?? "").trim() };
    }

    // Logged-out catalogue card: the link itself, the artwork in its first child
    if (card.matches('a[data-uia^="titleId-"]')) {
      const id = card.dataset.uia.slice("titleId-".length);
      const host = card.firstElementChild;
      if (!/^\d+$/.test(id) || !host) return null;
      const title = (card.getAttribute("aria-label") ?? "").replace(/^Go to\s+/i, "").trim();
      return { card, host, id, title };
    }

    // Member card
    const link = card.querySelector('a[href*="/watch/"], a[href*="/title/"]');
    const id = idFromHref(link?.getAttribute("href")) ?? idFromTracking(card);
    const host = card.querySelector(".boxart-container") ?? link;
    if (!id || !host) return null;
    const title = (link?.getAttribute("aria-label")
      || card.querySelector(".fallback-text")?.textContent
      || "").trim();
    return { card, host, id, title };
  }

  function scan() {
    if (!settings.enabled || dead) return;

    for (const card of document.querySelectorAll(CARD_SEL)) {
      const info = describeCard(card);
      if (!info) continue;
      const { host, id } = info;
      const current = host.dataset[KEY_ATTR];

      if (current === id && host.dataset[STATE_ATTR] === "failed") {
        if (!retryDue(id)) continue;
      } else if (current === id) {
        if (host.dataset[STATE_ATTR] === "done" && !host.querySelector(":scope > .kym-badge")) {
          ratingById.get(id)?.then((data) => {
            if (host.dataset[KEY_ATTR] === id) renderBadge(host, data);
          });
        }
        continue;
      }

      // New card, or a card re-used for another title
      clearHost(host);
      host.dataset[KEY_ATTR] = id;
      host.dataset[STATE_ATTR] = "pending";
      io.observe(host);
    }
    decoratePreviews();
  }

  function clearHost(host) {
    io.unobserve(host);
    host.querySelector(":scope > .kym-badge")?.remove();
    delete host.dataset[KEY_ATTR];
    delete host.dataset[STATE_ATTR];
  }

  // ── Rating lookup ───────────────────────────────────────────────────────

  const ratingById = new Map(); // video id → Promise<data|null|undefined>
  const failedAt = new Map();
  const RETRY_AFTER_MS = 60_000;

  function retryDue(id) {
    const t = failedAt.get(id);
    if (t === undefined) return true;
    if (Date.now() - t < RETRY_AFTER_MS) return false;
    failedAt.delete(id);
    ratingById.delete(id);
    return true;
  }

  // Resolves to the rating data, null (nothing to show), or undefined
  // (transient failure, retried later)
  function getRating(info) {
    if (!ratingById.has(info.id)) {
      const p = lookupRating(info).catch(() => undefined);
      ratingById.set(info.id, p);
      p.then((data) => { if (data === undefined) failedAt.set(info.id, Date.now()); });
    }
    return ratingById.get(info.id);
  }

  // ── Title data from hook.js (video id → movie/show, year, title) ───────

  const pageMeta = new Map();
  const metaWaiters = new Map(); // id → [resolve]

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.source !== "lbnf-hook" || !Array.isArray(e.data.items)) return;
    for (const it of e.data.items) {
      if (typeof it?.id !== "string") continue;
      pageMeta.set(it.id, it);
      metaWaiters.get(it.id)?.forEach((resolve) => resolve(it));
      metaWaiters.delete(it.id);
    }
  });
  window.postMessage({ source: "lbnf-content", type: "replay" }, location.origin);

  /** The page's data for this title, or null if it doesn't arrive in time. */
  function waitForMeta(id, ms) {
    if (pageMeta.has(id)) return Promise.resolve(pageMeta.get(id));
    return new Promise((resolve) => {
      const list = metaWaiters.get(id) ?? [];
      list.push(resolve);
      metaWaiters.set(id, list);
      setTimeout(() => resolve(pageMeta.get(id) ?? null), ms);
    });
  }

  async function lookupRating({ id, title }) {
    // Logged-in pages say what each tile is: shows need no lookup at all
    const m = await waitForMeta(id, 1500);
    if (m?.type === "Show") return null;

    const cacheKey = `id:${id}`;
    const cached = await msg({ type: "GET_CACHED", cacheKey });
    if (cached?.hit) return cached.data;
    if (dead) return undefined;

    const res = await msg({
      type: "GET_RATING", cacheKey, id,
      title: m?.title || title,
      year: m?.year ?? null,
      kind: m?.type ?? null,
    });
    if (!res?.success) return undefined;
    return res.data;
  }

  async function processHost(host) {
    const card = host.closest(CARD_SEL);
    const info = card && describeCard(card);
    if (!info || host.dataset[KEY_ATTR] !== info.id) return;

    host.dataset[STATE_ATTR] = "loading";
    const data = await getRating(info);
    if (host.dataset[KEY_ATTR] !== info.id) return; // card changed meanwhile

    if (data === undefined) {
      host.dataset[STATE_ATTR] = "failed";
      setTimeout(scheduleScan, RETRY_AFTER_MS + 1000);
      return;
    }
    host.dataset[STATE_ATTR] = "done";
    renderBadge(host, data);
  }

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      if (settings.enabled) processHost(e.target);
      else { delete e.target.dataset[KEY_ATTR]; delete e.target.dataset[STATE_ATTR]; }
    }
  }, { rootMargin: "300px 600px" });

  // ── Badge + hover card ──────────────────────────────────────────────────

  function renderBadge(host, data) {
    host.querySelector(":scope > .kym-badge")?.remove();
    if (!data || data.rating == null || isNaN(data.rating)) return;

    if (getComputedStyle(host).position === "static") host.style.position = "relative";

    const badge = document.createElement("div");
    badge.className = `kym-badge kym-badge-${tierOf(data.rating)}`;
    badge.textContent = fmtR(data.rating);
    badge.dataset.rating = String(data.rating);
    badge.title = "Letterboxd rating: open on Letterboxd";
    badge.setAttribute("role", "link");
    if (!badgeVisible(data.rating)) badge.style.display = "none";

    // The card plays or opens the title on click: keep badge clicks for us
    badge.addEventListener("pointerdown", (e) => e.stopPropagation());
    badge.addEventListener("mousedown", (e) => e.stopPropagation());
    badge.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (data.url) window.open(data.url, "_blank", "noopener,noreferrer");
    });

    badge.addEventListener("mouseenter", () => showHoverCard(badge, data));
    badge.addEventListener("mouseleave", scheduleHoverCardRemoval);

    host.appendChild(badge);
  }

  let hoverCard = null;
  let hoverTimer = null;

  function removeHoverCard() {
    clearTimeout(hoverTimer);
    hoverCard?.remove();
    hoverCard = null;
  }

  function scheduleHoverCardRemoval() {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (hoverCard && !hoverCard.matches(":hover")) removeHoverCard();
    }, 200);
  }

  function showHoverCard(badge, data) {
    if (!settings.enabled || !settings.showHoverCard) return;
    removeHoverCard();

    const count = fmtCount(data.ratingCount);
    const tier  = tierOf(data.rating);

    const hc = document.createElement("div");
    hc.className = "kym-hover-card";
    hc.innerHTML = `
      <a class="kym-hc-inner" href="${esc(data.url)}" target="_blank" rel="noopener noreferrer">
        <div class="kym-hc-header">
          <span class="kym-hc-title">${esc(data.title ?? "")}</span>
          ${data.year ? `<span class="kym-hc-year">${esc(data.year)}</span>` : ""}
        </div>
        <div class="kym-hc-stats-row">
          <div class="kym-hc-stars">${starBar(data.rating)}</div>
          <span class="kym-hc-score kym-text-${tier}">${fmtR(data.rating)}</span>
          ${count ? `<span class="kym-hc-count">${count} ratings</span>` : ""}
        </div>
        <div class="kym-hc-footer">View on Letterboxd ↗</div>
      </a>`;
    document.body.appendChild(hc);
    hoverCard = hc;

    const b = badge.getBoundingClientRect();
    const r = hc.getBoundingClientRect();
    const gap = 8;
    let top = b.top - r.height - gap;
    if (top < gap) top = b.bottom + gap;
    const left = Math.min(Math.max(gap, b.left), document.documentElement.clientWidth - r.width - gap); // excludes the scrollbar
    hc.style.top  = `${top}px`;
    hc.style.left = `${left}px`;
    requestAnimationFrame(() => hc.classList.add("kym-hover-card-visible"));

    hc.addEventListener("mouseleave", scheduleHoverCardRemoval);
  }

  // Page scroll only: rows scroll internally
  window.addEventListener("scroll", removeHoverCard, { passive: true });

  // ── Netflix's hover preview and details pop-up ──────────────────────────
  // Hovering a card opens a larger preview on top of it (and "More info"
  // opens a details pop-up, /browse?jbv={id}): show the same badge there.

  let lastCard = null;
  document.addEventListener("pointerover", (e) => {
    const card = e.target instanceof Element && e.target.closest(CARD_SEL);
    if (card) lastCard = card;
  }, { passive: true, capture: true });

  function previewId(preview) {
    const fromTracking = idFromTracking(preview);
    if (fromTracking) return fromTracking;
    const fromLink = [...preview.querySelectorAll('a[href*="/watch/"], a[href*="/title/"]')]
      .map((a) => idFromHref(a.getAttribute("href"))).find(Boolean);
    if (fromLink) return fromLink;
    if (preview.classList.contains("detail-modal") || /DETAIL/.test(preview.dataset.uia ?? "")) {
      const jbv = new URLSearchParams(location.search).get("jbv");
      if (jbv && /^\d+$/.test(jbv)) return jbv;
    }
    return lastCard?.isConnected ? describeCard(lastCard)?.id ?? null : null;
  }

  function decoratePreviews() {
    for (const preview of document.querySelectorAll(PREVIEW_SEL)) {
      const host = preview.querySelector('.previewModal--player_container, [data-uia="previewModal--player_container"]')
        ?? preview.querySelector(".previewModal--boxart")?.parentElement;
      if (!host) continue;
      preview.querySelectorAll(".kym-badge").forEach((b) => { if (b.parentElement !== host) b.remove(); });

      const id = previewId(preview) ?? "";
      if (host.dataset[KEY_ATTR] === id && (!id || host.querySelector(":scope > .kym-badge"))) continue;
      host.dataset[KEY_ATTR] = id;
      host.querySelector(":scope > .kym-badge")?.remove();
      if (!id) continue;

      // Usually already looked up for the card underneath
      getRating({ id, title: "" }).then((data) => {
        if (host.dataset[KEY_ATTR] === id && data) renderBadge(host, data);
      });
    }
  }

  // ── Observe the SPA ─────────────────────────────────────────────────────

  let scanTimer = null;
  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 250);
  }

  new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "attributes") { scheduleScan(); return; }
      for (const n of m.addedNodes) {
        if (!(n instanceof Element) || !n.classList.contains("kym-badge")) { scheduleScan(); return; }
      }
      for (const n of m.removedNodes) {
        if (!(n instanceof Element) || !n.classList.contains("kym-badge")) { scheduleScan(); return; }
      }
    }
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href", "data-uia"], // cards re-used for another title
  });

  scan();
})();
