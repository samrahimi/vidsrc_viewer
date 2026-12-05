// Regenerate the compact lookup after editing browser/data/downloads.json.
import {readFile, writeFile} from 'node:fs/promises';

const directory = new URL('../browser/data/', import.meta.url);
const rows = JSON.parse(await readFile(new URL('downloads.json', directory), 'utf8'));
const prefix = 'https://a.111477.xyz/movies/';
const folders = new Map();
for (const row of rows) {
    const slug = row.folderUrl.slice(prefix.length);
    if (!row.folderUrl.startsWith(prefix) || !/^[^/?#]+\/$/.test(slug)) {
        throw new Error('Invalid movie folder for ' + row.title);
    }
    for (const movie of [row, ...(row.alsoContains || [])]) {
        if (movie.tmdbId == null) continue;
        if (!Number.isSafeInteger(movie.tmdbId) || movie.tmdbId < 1) throw new Error('Invalid movie ID for ' + row.title);
        if (!folders.has(movie.tmdbId)) folders.set(movie.tmdbId, slug);
    }
}
const lines = [...folders].sort(([a], [b]) => a - b)
    .map(([id, slug]) => JSON.stringify(String(id)) + ':' + JSON.stringify(slug));
await writeFile(new URL('download-folders.json', directory), '{\n' + lines.join(',\n') + '\n}\n');
