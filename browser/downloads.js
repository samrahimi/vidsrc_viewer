// Ordinary browsing only needs the ID-to-folder index. Load poster data on the Downloads feed.
globalThis.VlixDownloads = (() => {
    const directory = 'https://a.111477.xyz/movies/';
    const icon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="icons/download.svg#download"></use></svg>';
    let indexRequest, feedRequest;

    async function read(file) {
        const response = await fetch('data/' + file);
        if (!response.ok) throw new Error('Download catalog unavailable');
        return response.json();
    }

    function folders() {
        return indexRequest ||= read('download-folders.json').catch(error => {
            indexRequest = null;
            throw error;
        });
    }

    function badge() {
        const mark = document.createElement('span');
        mark.className = 'download-badge';
        mark.title = 'Available to download';
        mark.setAttribute('role', 'img');
        mark.setAttribute('aria-label', mark.title);
        mark.innerHTML = icon;
        return mark;
    }

    async function markTile(tile, type, id, control = tile) {
        if (type !== 'movie') return;
        try {
            if (!(await folders())[id]) return;
            tile.append(badge());
            const label = control.getAttribute('aria-label');
            if (label) control.setAttribute('aria-label', label + ', available to download');
        } catch { /* Keep search and playback available offline. */ }
    }

    async function addLink(container, type, id, className) {
        if (type !== 'movie' || container.querySelector('.download-link')) return;
        try {
            const folder = (await folders())[id];
            if (!folder) return;
            const link = document.createElement('a');
            link.className = className + ' download-link';
            link.href = directory + folder;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.title = 'Open download folder in a new tab';
            link.innerHTML = icon;
            link.append('Download');
            container.append(link);
        } catch { /* Links are optional when the catalog is unavailable. */ }
    }

    function* movies(rows) {
        const seen = new Set();
        for (const row of rows) {
            if (row.kind === 'tv') continue;
            for (const movie of [row, ...(row.alsoContains || [])]) {
                if (movie.tmdbId && seen.has(movie.tmdbId)) continue;
                if (movie.tmdbId) seen.add(movie.tmdbId);
                yield {id:movie.tmdbId, title:movie.streamTitle || movie.title, year:movie.streamYear || movie.year,
                    poster_path:movie.poster, folderUrl:row.folderUrl};
            }
        }
    }

    function feed() {
        return feedRequest ||= read('downloads.json').then(rows => Array.from(movies(rows))).catch(error => {
            feedRequest = null;
            throw error;
        });
    }

    async function page(number) {
        const rows = await feed();
        const size = 64;
        return {results: rows.slice((number - 1) * size, number * size), total_pages: Math.ceil(rows.length / size)};
    }

    return { addLink, markTile, badge, page, movies };
})();
