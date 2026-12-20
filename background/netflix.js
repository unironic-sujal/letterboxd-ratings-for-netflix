/**
 * netflix.js — what a Netflix title is, from its public page
 *
 * Netflix cards only carry a video id and a title. The public title page
 * (www.netflix.com/title/{id}, the one shown to logged-out visitors) says
 * whether it is a movie and gives its release year. It is fetched without
 * cookies, so nothing about the user's account is involved.
 *
 *   JSON-LD   {"@type":"Movie","name":"Inception",…}   ("TVSeries" for shows)
 *   page data "latestYear":2010                        (release year)
 *
 * JSON-LD's dateCreated is the date the title was added to Netflix, not
 * its release date, so it is not used.
 */

const META_PREFIX = "nfmeta:";
const META_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CONCURRENT = 2;

let active = 0;
const queue = [];
const inFlight = new Map();

/**
 * @returns {Promise<{type: "Movie"|"Show"|null, title: string|null, year: string|null}|null>}
 *   null when the page can't be read (not offered in this country, removed…)
 */
export async function getNetflixMeta(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const key = META_PREFIX + id;

  const stored = (await chrome.storage.local.get(key))[key];
  if (stored && Date.now() - stored.at < META_TTL_MS) return stored.meta;

  if (!inFlight.has(id)) {
    const p = limited(() => fetchMeta(id))
      .then(async (meta) => {
        await chrome.storage.local.set({ [key]: { at: Date.now(), meta } });
        return meta;
      })
      .finally(() => inFlight.delete(id));
    inFlight.set(id, p);
  }
  return inFlight.get(id);
}

async function fetchMeta(id) {
  const res = await fetch(`https://www.netflix.com/title/${id}`, {
    credentials: "omit",
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Netflix title page HTTP ${res.status}`);
  return parseTitlePage(await res.text());
}

export function parseTitlePage(html) {
  let ld = null;
  for (const m of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      if (j?.["@type"] && j.name) { ld = j; break; }
    } catch { /* not this one */ }
  }
  if (!ld) return null;

  const t = String(ld["@type"]);
  const type = t === "Movie" ? "Movie" : /Series|Show/i.test(t) ? "Show" : null;
  const year = html.match(/"latestYear":((?:19|20)\d{2})\b/)?.[1] ?? null;
  return { type, title: ld.name, year };
}

function limited(fn) {
  return new Promise((resolve, reject) => {
    queue.push({ fn, resolve, reject });
    pump();
  });
}

function pump() {
  while (active < MAX_CONCURRENT && queue.length) {
    const { fn, resolve, reject } = queue.shift();
    active++;
    fn().then(resolve, reject).finally(() => { active--; pump(); });
  }
}
