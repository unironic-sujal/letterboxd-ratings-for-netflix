/**
 * background.js — Service Worker (Chrome MV3)
 *
 * Handles all Letterboxd/TMDB network requests for the content script.
 *
 * Messages:
 *   { type: "GET_CACHED", cacheKey }
 *     → { hit: boolean, data: RatingResult|null }
 *   { type: "GET_RATING", cacheKey, id, title, year?, kind? }
 *     year / kind ("Movie" | "Show"): from the page's own data when logged in
 *     id: Netflix video id. Its public title page says whether it is a movie
 *     and gives the year; title (from the card) is used if that page can't
 *     be read.
 *     → { success: true, data: RatingResult|null } | { success: false, error }
 *
 * RatingResult: { rating: number|null, ratingCount, title, year, tmdbId, slug, url }
 */

import { fetchLetterboxdRating } from "./letterboxd.js";
import { getCached, setCached, purgeLegacyCache } from "./cache.js";
import { getNetflixMeta } from "./netflix.js";

const SETTINGS_KEY = "lbnf_settings";

chrome.runtime.onInstalled.addListener(() => {
  purgeLegacyCache().catch(() => {});
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "GET_CACHED") {
    cacheTtlMs()
      .then((ttl) => getCached(message.cacheKey, ttl))
      .then(sendResponse, () => sendResponse({ hit: false, data: null }));
    return true;
  }

  if (message?.type === "GET_RATING") {
    handleGetRating(message)
      .then((data) => sendResponse({ success: true, data }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  return false;
});

async function cacheTtlMs() {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  const days = result[SETTINGS_KEY]?.cacheDurationDays ?? 7;
  return days * 24 * 60 * 60 * 1000;
}

// Several tiles for the same film may ask at once: share one lookup
const inFlight = new Map();

async function handleGetRating(req) {
  const { cacheKey } = req;
  if (!cacheKey) throw new Error("missing cacheKey");

  const cached = await getCached(cacheKey, await cacheTtlMs());
  if (cached.hit) return cached.data;

  if (!inFlight.has(cacheKey)) {
    const p = (async () => {
      // Throws on network errors / rate limiting → nothing is cached, retried later
      // Logged-in pages give type and year (req.kind, req.year); otherwise
      // read them from the title's public page
      const known = req.kind === "Movie" && req.year;
      const meta = known || req.kind === "Show" || !req.id ? null : await getNetflixMeta(req.id);
      let result = null;
      if (known || meta?.type === "Movie" || (!meta && req.kind !== "Show" && req.title)) {
        const title = (known ? req.title : meta?.title) || req.title;
        const year = known ? req.year : meta?.year ?? null;
        console.log(`[LB-NF] Fetching "${title}" (year=${year}, id=${req.id})`);
        result = await fetchLetterboxdRating({ title, year });
      }
      await setCached(cacheKey, result);
      return result;
    })().finally(() => inFlight.delete(cacheKey));
    inFlight.set(cacheKey, p);
  }
  return inFlight.get(cacheKey);
}
