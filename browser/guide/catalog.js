// Only TMDB records can become playable cards.
function normalize(title) {
    return (title || '').normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu, '');
}

function library(key) {
    try {
        const items = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(items) ? items : [];
    } catch { return []; }
}

export function viewerContext() {
    function describe(item) {
        return {
            title: item.title || item.name, year: item.year, type: item.media_type || item.type,
            id: item.id, genres: item.genres?.map(g => typeof g === 'string' ? g : g.name)
        };
    }
    const query = new URLSearchParams(location.search);
    const current = document.querySelector('#video-player') ? {
        type: query.get('type'), tmdbId: query.get('tmdbId'), title: document.querySelector('#media-title')?.textContent
    } : undefined;
    return JSON.stringify({
        recentWatches: library('vidsrc_history').slice(0, 50).map(describe),
        favorites: library('vidsrc_favorites').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 150).map(describe),
        current
    });
}

async function resolvePick(pick, config) {
    if (!pick || !['movie', 'tv'].includes(pick.type) || typeof pick.title !== 'string' || !pick.title.trim()) return null;
    const url = new URL(config.tmdbBaseUrl + '/search/' + pick.type);
    url.search = new URLSearchParams({api_key: config.tmdbApiKey, query: pick.title, include_adult: 'false'});
    const wanted = normalize(pick.title);
    const yearOf = r => (r.release_date || r.first_air_date || '').slice(0, 4);
    async function search() {
        const res = await fetch(url, {signal: AbortSignal.timeout(15000)});
        if (!res.ok) throw Error('The movie catalog is unavailable. Please try again.');
        const {results} = await res.json();
        return results.filter(r => [r.title, r.original_title, r.name, r.original_name].some(t => normalize(t) === wanted));
    }
    // Scope common/remade titles to the supplied release year before considering regional date differences.
    const yearParam = pick.type === 'tv' ? 'first_air_date_year' : 'primary_release_year';
    url.searchParams.set(yearParam, String(pick.year));
    let item = (await search()).find(r => yearOf(r) === String(pick.year));
    if (!item) {
        url.searchParams.delete(yearParam);
        const matches = await search();
        const close = matches.filter(r => yearOf(r) && Math.abs(Number(yearOf(r)) - pick.year) <= 1);
        item = matches.find(r => yearOf(r) === String(pick.year)) || (close.length === 1 ? close[0] : null);
    }
    if (!item || !Number.isSafeInteger(item.id)) return null;
    return {
        id: item.id, type: pick.type, title: item.title || item.name, year: yearOf(item),
        poster: item.poster_path, vote_average: item.vote_average, genre_ids: item.genre_ids,
        reason: typeof pick.reason === 'string' ? pick.reason : ''
    };
}

export async function resolvePicks(picks) {
    if (!picks.length) return [];
    const config = window.AppConfig?.tmdbApiKey ? window.AppConfig : await window.loadConfig();
    const records = await Promise.all(picks.map(p => resolvePick(p, config)));
    const unique = new Map();
    for (const item of records) {
        if (item) unique.set(item.type + ':' + item.id, item);
    }
    return [...unique.values()];
}
