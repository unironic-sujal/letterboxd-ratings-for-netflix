# Letterboxd Ratings for Netflix — Privacy Policy

This extension does not collect, transmit, or store any personal data.

- All badge data is fetched from public sources (Letterboxd film pages and the TMDB API) and cached locally in your browser via `chrome.storage.local`. Your settings are stored there too.
- To tell movies from series and find a movie's release year, the extension reads only these fields from the catalogue data the Netflix page itself has downloaded: title id, movie or series, release year and title. Other data in it (such as your viewing progress) is ignored and never stored or sent anywhere.
- When that isn't available, it reads Netflix's public title pages (`netflix.com/title/{id}`, the pages shown to logged-out visitors). They are fetched without your cookies, so your account is not involved.
- It does not read or store anything about your Netflix account, profiles, subscription or viewing history.
- The only information sent anywhere is a title's Netflix id (to Netflix) and a movie's title and year (to TMDB and Letterboxd), to look up its rating.
- The extension does not communicate with any server other than `www.netflix.com`, `letterboxd.com`, `api.tmdb.org` and `api.themoviedb.org` (the same TMDB API under two addresses).
- No analytics, tracking or third-party services are used.
