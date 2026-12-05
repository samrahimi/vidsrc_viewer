// Used by the web app, the native app shell and the catalog Worker.
globalThis.VlixUrls = (() => {
    function titlePath(type, id, title, year) {
        const slug = String(title || '').normalize('NFKD').replace(/\p{M}/gu, '')
            .toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
        const parts = [slug, /^\d{4}$/.test(year) ? year : '', id].filter(Boolean);
        return '/' + (type === 'tv' ? 'tv' : 'movies') + '/' + encodeURIComponent(parts.join('-'));
    }

    function player(type, id, title, year, season, episode) {
        const hosted = document.documentElement.hasAttribute('data-public-catalog');
        const path = hosted ? titlePath(type, id, title, year) : 'stream.html';
        const query = new URLSearchParams(hosted ? {} : {type, tmdbId: id});
        if (type === 'tv' && season != null && episode) {
            query.set('season', season);
            query.set('episode', episode);
        }
        return path + (query.size ? '?' + query : '');
    }

    return {titlePath, player};
})();
