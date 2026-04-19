# OpenCLI Twitch Search — Phase 1 Discovery Findings

**Date:** 2026-04-18
**Goal:** identify the mechanism backing Twitch's keyword video search on `twitch.tv/search`.

## Headline

Twitch renders search results as fully-hydrated HTML in the DOM, keyed by stable `data-a-target` product attributes. We can skip GraphQL entirely and extract rows via DOM queries. Auth tier drops from Tier 3/4 (HEADER/INTERCEPT) to **Tier 5 `UI`** — but with resilient, non-class-name selectors.

## Target URL

```
https://www.twitch.tv/search?term=<query>&type=videos
```

- Without `&type=videos`: mixed results page renders only ~3 videos initially, expandable to 8 via a "Show N more videos" button. Hard cap 8.
- With `&type=videos`: dedicated videos view renders 15 videos. No pagination, no infinite scroll, no "Show more" expansion. **Hard cap: 15 per query.**

This cap is a **product-level limit of the generic search page**, not a technical ceiling we can work around without drilling into the private GraphQL API (which has its own integrity/hash maintenance cost — see `Projects/TwitchClipper/OpenCLI Twitch Search Integration.md` Phase 5).

## DOM Contract

Stable selector per video: `[data-a-target="search-result-video"]`

| Field | Source | Example |
|-------|--------|---------|
| `videoId` | regex `/^\/[^/]+\/video\/(\d+)/` on `a[href]` | `2750388619` |
| `channelLogin` | regex first segment of same href | `repaz` |
| `channelName` | `p[title]` within card | `Repaz` |
| `title` | `img.search-result-card__img[alt]` | `🔥French Challenge 🔥...` |
| `thumbnail` | `img.search-result-card__img[src]` | `https://static-cdn.jtvnw.net/cf_vods/.../thumb0-214x120.jpg` |
| `duration` | `.tw-media-card-stat` text | `6:08:24` |
| `category` | `a[href^="/directory/category/"]` text | `ELDEN RING` |
| `views` | `span[title]` matching `/view/i` | `24.6K views` |
| `published` | next `span[title]` in card | `Yesterday` / `13 hours ago` |
| `url` | `https://www.twitch.tv` + href | `https://www.twitch.tv/repaz/video/2750388619` |

**Note on fragility:** the CSS classes like `InjectLayout-sc-1i43xsx-0 iOktye` are emotion/styled-components hashes that WILL rotate on every Twitch deploy. We must rely **exclusively** on `data-a-target`, `search-result-card__img`, `tw-media-card-stat`, `p[title]`, and `span[title]` — product-level hooks Twitch uses for its own analytics and accessibility. These are far more stable.

**Caveat on dates/views:** both are humanized strings (`"Yesterday"`, `"24.6K views"`). If normalized timestamps are needed downstream, we'd need the GraphQL path. For twine's current search use case, humanized is fine.

## Auth

- Tested with a **logged-in** Chrome session. Results render normally.
- Not yet tested with logged-out session — flagged as Phase 4 verification item. Twitch's search page is typically accessible without login, so this should work, but must be confirmed.

## Session Assumptions

- Chrome with OpenCLI Browser Bridge extension loaded.
- No integrity token, no OAuth bearer, no `Client-ID` header needed — we're consuming rendered HTML, not calling an API.

## Network-Capture Notes (For Future Reference)

During discovery, I attempted to inspect GraphQL traffic via `opencli browser network --detail <N>`. Two operational caveats for any future API-tier work:

1. The capture buffer is wiped by certain commands — after `network --all` or consecutive `--detail` calls, subsequent list/detail calls return "No requests captured." Work around by piping `network --detail <N>` for ONE index immediately after the navigate+wait cycle.
2. Batched Apollo operations (`[{...}, {...}]`) show only the first object's data in the list view; need to detail and parse the full array.

These matter only if we later pivot to the GraphQL path.

## Extractor Prototype (Verified Working)

```javascript
(() => {
  const cards = document.querySelectorAll('[data-a-target="search-result-video"]');
  const out = [];
  for (const card of cards) {
    const videoLink = card.querySelector('a[href*="/video/"]');
    const href = videoLink ? videoLink.getAttribute('href') : '';
    const m = href.match(/^\/([^/]+)\/video\/(\d+)/);
    const channelLogin = m ? m[1] : '';
    const videoId = m ? m[2] : '';
    const img = card.querySelector('img.search-result-card__img');
    const title = img ? (img.getAttribute('alt') || '') : '';
    const thumb = img ? (img.getAttribute('src') || '') : '';
    const duration = (card.querySelector('.tw-media-card-stat')?.textContent || '').trim();
    const channelNameEl = card.querySelector('p[title]');
    const channelName = channelNameEl ? (channelNameEl.getAttribute('title') || channelNameEl.textContent || '') : '';
    const catLink = card.querySelector('a[href^="/directory/category/"]');
    const category = catLink ? (catLink.textContent || '').trim() : '';
    const spans = [...card.querySelectorAll('span[title]')];
    const viewsSpan = spans.find(s => /view/i.test(s.getAttribute('title') || ''));
    const publishedSpan = spans.find(s => s !== viewsSpan);
    const views = viewsSpan ? (viewsSpan.getAttribute('title') || '') : '';
    const published = publishedSpan ? (publishedSpan.getAttribute('title') || '') : '';
    out.push({
      videoId, channelLogin, channelName, title, duration,
      category, views, published, thumb,
      url: 'https://www.twitch.tv' + href
    });
  }
  return out;
})()
```

Verified against query `elden ring` — returned all 15 rows cleanly populated.

## Strategy Decision — Phase 2 Preview

Because the data is already in the DOM, we skip the original auth-tier decision:

- **Chosen strategy: `Strategy.COOKIE`** (browser-backed) — simplest path; OpenCLI opens a browser tab anyway.
- `func()` shape: `page.goto(URL)` → `page.wait(3)` → `page.evaluate(<extractor above>)` → slice to `--limit`.
- No `fetch()`, no `installInterceptor`, no hash constant to refresh.

**Skipped entirely:**
- Persisted-query SHA256 hash capture (not needed — we're not calling GraphQL).
- Client-Integrity handshake (not needed — we're not calling GraphQL).
- Tier 4 interceptor fallback.

Phase 5 reliability work reduces to a single concern: DOM drift. Mitigation is already baked into the selector choice (data-a-target + product class names only).

## Unresolved Questions (Phase 4 verification)

- [ ] Does this work logged-out? (Expected yes, untested.)
- [ ] How does the 15-result cap interact with `--limit > 15`? (Probably truncate silently; must cap input.)
- [ ] Behavior with non-ASCII queries (`elden+ring` uses `+`; what about CJK?). URL encoding via `encodeURIComponent` should handle this.
- [ ] Does `type=videos` still filter when query matches a category name exactly (e.g., `valorant`)?
