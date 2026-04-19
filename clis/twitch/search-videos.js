/**
 * Twitch video search — DOM extraction from twitch.tv/search?type=videos.
 *
 * Why DOM rather than GraphQL: the rendered HTML at /search?term=<q>&type=videos
 * contains stable product-level selectors (data-a-target="search-result-video").
 * This avoids rotating persisted-query hashes and Client-Integrity tokens.
 *
 * Product-level cap: Twitch renders at most 15 cards on this page with no
 * pagination or lazy-load. `--limit` above 15 is silently clamped.
 *
 * Selector contract and background: docs/opencli-twitch-discovery.md
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { CommandExecutionError } from '@jackwener/opencli/errors';

export const TWITCH_SEARCH_HARD_CAP = 15;

export function normalizeRow(raw, rank) {
    return {
        rank,
        title: raw.title || '',
        channel: raw.channelName || raw.channelLogin || '',
        category: raw.category || '',
        duration: raw.duration || '',
        views: raw.views || '',
        published: raw.published || '',
        url: raw.url || '',
    };
}

const IN_PAGE_EXTRACTOR = `(() => {
  const cards = document.querySelectorAll('[data-a-target="search-result-video"]');
  const rows = [];
  for (const card of cards) {
    const videoLink = card.querySelector('a[href*="/video/"]');
    const href = videoLink ? videoLink.getAttribute('href') : '';
    const m = href.match(/^\\/([^/]+)\\/video\\/(\\d+)/);
    const channelLogin = m ? m[1] : '';
    const videoId = m ? m[2] : '';
    const img = card.querySelector('img.search-result-card__img');
    const title = img ? (img.getAttribute('alt') || '') : '';
    const duration = (card.querySelector('.tw-media-card-stat')?.textContent || '').trim();
    const channelNameEl = card.querySelector('p[title]');
    const channelName = channelNameEl
      ? (channelNameEl.getAttribute('title') || channelNameEl.textContent || '').trim()
      : '';
    const catLink = card.querySelector('a[href^="/directory/category/"]');
    const category = catLink ? (catLink.textContent || '').trim() : '';
    const spans = [...card.querySelectorAll('span[title]')];
    const viewsSpan = spans.find(s => /view/i.test(s.getAttribute('title') || ''));
    const publishedSpan = spans.find(s => s !== viewsSpan);
    const views = viewsSpan ? (viewsSpan.getAttribute('title') || '') : '';
    const published = publishedSpan ? (publishedSpan.getAttribute('title') || '') : '';
    rows.push({
      videoId,
      channelLogin,
      channelName,
      title,
      duration,
      category,
      views,
      published,
      url: href ? ('https://www.twitch.tv' + href) : '',
    });
  }
  const bodyHtml = document.body ? document.body.innerHTML : '';
  const headingPresent = bodyHtml.includes('Past videos') || bodyHtml.includes('>Videos<');
  return { rows, headingPresent };
})()`;

cli({
    site: 'twitch',
    name: 'search-videos',
    description: `Search Twitch VODs by keyword (hard cap ${TWITCH_SEARCH_HARD_CAP} results)`,
    domain: 'www.twitch.tv',
    strategy: Strategy.COOKIE,
    browser: true,
    args: [
        { name: 'query', type: 'string', required: true, positional: true, help: 'Search query' },
        {
            name: 'limit',
            type: 'int',
            default: TWITCH_SEARCH_HARD_CAP,
            help: `Max results (hard cap ${TWITCH_SEARCH_HARD_CAP})`,
        },
    ],
    columns: ['rank', 'title', 'channel', 'category', 'duration', 'views', 'published', 'url'],
    func: async (page, kwargs) => {
        const query = String(kwargs.query || '').trim();
        if (!query) throw new CommandExecutionError('Empty query');
        const requested = Number(kwargs.limit) || TWITCH_SEARCH_HARD_CAP;
        const limit = Math.min(Math.max(requested, 1), TWITCH_SEARCH_HARD_CAP);
        const url = `https://www.twitch.tv/search?term=${encodeURIComponent(query)}&type=videos`;
        await page.goto(url);
        await page.wait(3);
        const payload = await page.evaluate(IN_PAGE_EXTRACTOR);
        if (!payload || !Array.isArray(payload.rows)) {
            throw new CommandExecutionError('Twitch search returned unexpected shape');
        }
        if (payload.rows.length === 0 && payload.headingPresent) {
            throw new CommandExecutionError(
                'Twitch search DOM contract broke: page loaded but extractor found zero cards',
                'The data-a-target="search-result-video" selector may have drifted. See docs/opencli-twitch-discovery.md.'
            );
        }
        if (payload.rows.length === 0) {
            return [];
        }
        return payload.rows.slice(0, limit).map((raw, i) => normalizeRow(raw, i + 1));
    },
});
