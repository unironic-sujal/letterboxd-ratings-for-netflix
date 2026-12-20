/**
 * hook.js — runs in the page (MAIN world) on netflix.com
 *
 * Netflix's member pages already know, for every tile, whether it is a
 * movie or a show and its release year:
 *   - first rows: the page's GraphQL cache, netflix.reactContext.models.graphql.data
 *     { "Movie:{\"videoId\":83074116}": { __typename: "Movie", videoId, releaseYear, title, … } }
 *   - rows loaded later: responses from www.netflix.com/graphql (same objects)
 *
 * This script reads only __typename, videoId, releaseYear and title from those
 * objects (nothing about the account, profiles or viewing) and posts them to
 * content.js, which runs in the extension's isolated world.
 */
(() => {
  const SOURCE = "lbnf-hook";
  const seen = new Map(); // videoId → item

  function collect(root) {
    const items = [];
    const walk = (o, depth) => {
      if (!o || typeof o !== "object" || depth > 30) return;
      if (Array.isArray(o)) { for (const v of o) walk(v, depth + 1); return; }
      const t = o.__typename;
      if ((t === "Movie" || t === "Show") && Number.isInteger(o.videoId)) {
        const id = String(o.videoId);
        const prev = seen.get(id);
        const item = {
          id,
          type: t,
          year: Number.isInteger(o.releaseYear) ? String(o.releaseYear) : prev?.year ?? null,
          title: typeof o.title === "string" ? o.title : prev?.title ?? null,
        };
        if (!prev || prev.year !== item.year || prev.title !== item.title) {
          seen.set(id, item);
          items.push(item);
        }
      }
      for (const k in o) {
        const v = o[k];
        if (v && typeof v === "object") walk(v, depth + 1);
      }
    };
    walk(root, 0);
    if (items.length) window.postMessage({ source: SOURCE, items }, location.origin);
  }

  // Rows loaded while browsing
  const origFetch = window.fetch;
  window.fetch = function (...args) {
    const p = origFetch.apply(this, args);
    try {
      const url = typeof args[0] === "string" ? args[0] : args[0]?.url ?? String(args[0] ?? "");
      if (/\/graphql\b/.test(url)) {
        p.then((res) => res.clone().json()).then(collect).catch(() => {});
      }
    } catch { /* never break the page */ }
    return p;
  };

  // First rows, from the page's own cache (may be replaced on navigation)
  let lastCache = null;
  function readCache() {
    const cache = window.netflix?.reactContext?.models?.graphql?.data;
    if (cache && cache !== lastCache) {
      lastCache = cache;
      collect(Object.values(cache));
    }
  }
  document.addEventListener("DOMContentLoaded", readCache);
  window.addEventListener("load", readCache);
  setTimeout(readCache, 3000);

  // content.js asks for everything seen so far when it starts
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.source !== "lbnf-content" || e.data.type !== "replay") return;
    readCache();
    if (seen.size) window.postMessage({ source: SOURCE, items: [...seen.values()] }, location.origin);
  });
})();
