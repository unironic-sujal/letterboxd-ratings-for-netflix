# Letterboxd Ratings for Netflix

A Chrome extension that overlays **Letterboxd community ratings** on every movie tile as you browse [Netflix](https://www.netflix.com) — no clicking, no searching, no account needed.

![License](https://img.shields.io/badge/license-MIT-00e054)

---

## Features

- **Instant badges** — Color-coded rating pills appear automatically on every movie tile
  - 🟢 **Green** — 4.0 and above
  - 🟠 **Orange** — 3.0–3.9
  - 🟡 **Amber** — 2.0–2.9
  - 🔴 **Red** — below 2.0

- **Movies only** — Rows, search results, My List and the catalogue pages all get badges; series are skipped

- **Out of the way** — The badge sits in the tile's bottom-right corner, clear of Netflix's "N", "TOP 10" and "Recently added" marks, and also appears on the preview that opens when you hover a tile and in the details pop-up

- **Hover detail card** — Hover any badge to see title, year, star rating, rating count, and a direct Letterboxd link. Click the badge to open the film on Letterboxd

- **Right film, every time** — Each title's year comes from Netflix itself, the film is matched on TMDB by title and year, and a Letterboxd page is only accepted if it is that exact TMDB film. No badge is better than a wrong one

- **Min. rating filter** — Slider in the popup to hide badges below a score you set (e.g. only show ≥ 3.5)

- **Smart caching** — Ratings cached locally for 1, 7, or 30 days (your choice). Repeat visits are instant

- **Privacy first** — No account, no tracking, no personal data collected

---

## Installation

### Manual install (developer mode)
1. Download or clone this repo
2. Open Chrome and go to `chrome://extensions`
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked** and select the repo folder

---

## How it works

```
Netflix page loads
        ↓
content.js finds the tiles (IntersectionObserver + MutationObserver):
  • a[data-uia="standard-card | progress-card | ranked-card"]
    linking to /browse?jbv={id}               (logged in, current layout)
  • .title-card with a /watch/{id} link        (logged in, older layout)
  • a[data-uia="titleId-{id}"] /title/{id}     (catalogue pages, logged out)
        ↓
Movie or series + release year:
  • logged in: hook.js reads them from the data Netflix's page already
    has (its GraphQL cache and responses) — series are skipped at once
  • otherwise: the public title page (netflix.com/title/{id}, fetched
    without cookies)
        ↓ (movies only, cache miss)
TMDB search: same title + same year (±1 for festival dating) → TMDB id
        ↓
Letterboxd film pages tried by slug (title, title-year…) and accepted only
when the page's TMDB id matches
        ↓
Result cached locally + badge added to the tile
```

Letterboxd's `/tmdb/` redirect and search pages are behind a Cloudflare
check that extensions can't pass, which is why pages are found by slug.
The TMDB API is called through `api.tmdb.org` first, as some ISPs block
`api.themoviedb.org`.

---

## Project structure

```
letterboxd ratings for Netflix/
├── manifest.json
├── background/
│   ├── background.js     # Service worker — handles messages, cache TTL
│   ├── netflix.js        # Movie or series + year from the public title page
│   ├── letterboxd.js     # TMDB match + Letterboxd page lookup
│   └── cache.js          # chrome.storage.local TTL wrapper
├── content/
│   ├── hook.js           # Runs in the page: movie/series + year from Netflix's data
│   └── content.js        # Finds tiles, adds badges + hover card
├── ui/
│   └── styles.css        # Badge + hover card styles
├── popup/
│   ├── popup.html
│   ├── popup.js
│   └── popup.css
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## Settings

| Setting | Description | Default |
|---|---|---|
| Enable extension | Master toggle | On |
| Badge on posters | Show rating pill on tiles | On |
| Hover detail card | Show expanded card on hover | On |
| Cache duration | 1 / 7 / 30 days | 7 days |
| Min. rating filter | Hide badges below this score | Off |

---

## Privacy

This extension does not collect any personal data. All processing happens locally in your browser. To tell movies from series and find their year it reads the catalogue data Netflix's page already has (title id, movie or series, release year, title), or Netflix's public title pages fetched without your cookies; it never reads or stores your account, profiles or viewing history. Ratings are fetched from letterboxd.com and the TMDB API (api.tmdb.org / api.themoviedb.org); only movie titles and years are sent. See [PRIVACY.md](PRIVACY.md).

---

## Contributing

Issues and pull requests are welcome! If a movie is showing the wrong rating, please open an issue with:
- The movie name
- The Netflix URL
- What rating was shown vs. what it should be

---

## License

MIT
