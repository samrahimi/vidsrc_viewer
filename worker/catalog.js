import '../browser/public-urls.js';
import '../browser/downloads.js';
import '../browser/browse-catalog.js';
import settings from '../browser/settings.json';

const {COLLECTIONS, PAGES, MOVIE_GENRES, TV_GENRES} = globalThis.VlixBrowse;
const {titlePath} = globalThis.VlixUrls;
const genreNames = {
    28:'Action', 12:'Adventure', 16:'Animation', 35:'Comedy', 80:'Crime', 99:'Documentary',
    18:'Drama', 10751:'Family', 14:'Fantasy', 36:'History', 27:'Horror', 10402:'Music',
    9648:'Mystery', 10749:'Romance', 878:'Science Fiction', 53:'Thriller', 10752:'War', 37:'Western',
    10759:'Action & Adventure', 10762:'Kids', 10763:'News', 10764:'Reality', 10765:'Sci-Fi & Fantasy',
    10766:'Soap', 10767:'Talk', 10768:'War & Politics'
};
const feeds = new Map(Object.entries(COLLECTIONS));
for (const [type, genres] of [['movie', MOVIE_GENRES], ['tv', TV_GENRES]]) {
    for (const id of genres) {
        feeds.set(type + '-' + id, {
            title: genreNames[id] + (type === 'tv' ? ' Shows' : ' Movies'), type, path: '/discover/' + type,
            params: {with_genres:id, with_original_language:'en', 'vote_count.gte':20, sort_by:'popularity.desc'}
        });
    }
}

const day = 86400;
// A deployment may change the HTML shell or its catalog assets before a day's cache expires.
const release = env => env.VLIX_VERSION?.id || 'local-v15';
const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => entities[c]);
const notFound = () => new Response('Page not found.', {status:404});

// Cache normalized keys at the edge. Tracking parameters, user agents and episode numbers share entries.
async function cached(origin, key, make) {
    const request = new Request(origin + '/__catalog_cache/v5/' + key);
    const hit = await caches.default.match(request);
    if (hit) return hit;
    const response = await make();
    if (response.ok || response.status === 404) {
        response.headers.set('Cache-Control', 'public, max-age=' + day);
        await caches.default.put(request, response.clone());
    }
    return response;
}

async function tmdb(path, params) {
    const endpoint = new URL(settings.tmdbBaseUrl + path);
    endpoint.search = new URLSearchParams({...params, api_key:settings.tmdbApiKey});
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const res = await fetch(endpoint, {signal:AbortSignal.timeout(10000)});
            if (res.status === 404) return null;
            if (res.ok) return await res.json();
            if (res.status === 429 && !attempt) {
                await new Promise(resolve => setTimeout(resolve, Math.min(10, Number(res.headers.get('Retry-After')) || 1) * 1000));
                continue;
            }
            throw new Error('TMDB returned ' + res.status);
        } catch (error) {
            if (attempt) throw error;
        }
    }
}

function media(item, forcedType) {
    const type = forcedType || item.media_type;
    if (!['movie','tv'].includes(type)) return null;
    const title = item.title || item.name;
    const year = (item.release_date || item.first_air_date || '').slice(0, 4);
    return {type, id:item.id, title, year, path:titlePath(type, item.id, title, year), poster:item.poster_path};
}

async function sourcePage(key, page) {
    const spec = feeds.get(key);
    const data = await tmdb(spec.path, {...spec.params, page});
    if (!data) throw new Error('Catalog page unavailable');
    let items = data.results.map(item => media(item, spec.type)).filter(Boolean);
    if (spec.top10) items = items.slice(0, 10);
    return {items, pages:spec.top10 ? 1 : Math.min(data.total_pages, 15)};
}

async function feed(origin, env, key) {
    if (key === 'downloads') {
        const res = await cached(origin, release(env) + '/downloads', async () => {
            const asset = await env.ASSETS.fetch(new URL('/data/downloads.json', origin));
            if (!asset.ok) throw new Error('Download catalog unavailable');
            const rows = await asset.json();
            const items = [];
            for (const movie of globalThis.VlixDownloads.movies(rows)) {
                if (!movie.id) continue;
                items.push({...movie, type:'movie', poster:movie.poster_path, path:titlePath('movie',movie.id,movie.title,movie.year)});
                if (items.length === 300) break;
            }
            return Response.json(items);
        });
        return res.json();
    }
    const snapshot = await cached(origin, 'feed/' + key, async () => {
        const first = await sourcePage(key, 1);
        const rest = [];
        for (let page = 2; page <= first.pages; page += 4) {
            const count = Math.min(4, first.pages - page + 1);
            rest.push(...await Promise.all(Array.from({length:count}, (_, offset) => sourcePage(key, page + offset))));
        }
        const unique = new Map();
        for (const page of [first, ...rest]) for (const item of page.items) unique.set(item.path, item);
        return Response.json([...unique.values()]);
    });
    return snapshot.json();
}

function feedDirectory() {
    return '<nav aria-label="Public catalog">' + [...feeds].map(([key, spec]) =>
        '<a class="chip" href="/browse/' + key + '">' + esc(spec.title) + '</a>').join(' ') + '</nav>';
}

function cards(items, folders) {
    return '<ul class="public-grid">' + items.map(item =>
        '<li><a href="' + esc(item.path) + '">' + (item.poster ? '<img loading="lazy" width="154" height="231" alt="" src="https://image.tmdb.org/t/p/w154' + esc(item.poster) + '">' : '') +
        (item.type === 'movie' && folders[item.id] ? '<span class="download-badge" role="img" aria-label="Available to download" title="Available to download">' + downloadIcon + '</span>' : '') +
        '<strong>' + esc(item.title) + '</strong> <small>' + esc(item.year) + '</small></a></li>').join('') + '</ul>';
}

function meta(url, description) {
    return '<base href="/"><link rel="canonical" href="' + esc(url) + '"><meta name="description" content="' + esc(description) + '">';
}

async function shell(env, origin, page) {
    const asset = await env.ASSETS.fetch(new URL(page, origin));
    if (!asset.ok) throw new Error('App shell unavailable');
    // Strip the static asset validator before rewriting its content for a particular title.
    return new Response(asset.body, {headers:{'Content-Type':'text/html; charset=utf-8'}});
}

async function listing(env, origin, key) {
    const spec = feeds.get(key);
    const folders = await downloadFolders(env, origin);
    let body, title, intro;
    if (key === 'home') {
        title = 'Vlix | Movies and TV Shows';
        intro = 'Browse trending movies, TV shows and genre collections on Vlix.';
        const keys = PAGES.home.rows.map(row => Array.isArray(row) ? row.join('-') : row);
        const rows = await Promise.all(keys.map(async k => {
            const data = await sourcePage(k, 1);
            return '<section><h2><a href="/browse/' + k + '">' + esc(feeds.get(k).title) + '</a></h2>' + cards(data.items, folders) + '</section>';
        }));
        body = '<div class="public-catalog"><h1>Movies and TV Shows</h1>' + rows.join('') + feedDirectory() + '</div>';
    } else if (key === 'directory') {
        title = 'Browse movies and TV shows | Vlix';
        intro = 'Browse all public Vlix movie and TV collections.';
        body = '<section class="public-catalog" data-feed=""><h1>Browse all categories</h1>' + feedDirectory() + '</section>';
    } else {
        title = spec.title + ' | Vlix';
        intro = 'Explore ' + spec.title + ' on Vlix.';
        body = '<section class="public-catalog" data-feed="' + (spec.type === 'tv' ? 'tv' : spec.type === 'movie' ? 'movies' : '') +
            '"><h1>' + esc(spec.title) + '</h1>' + cards(await feed(origin, env, key), folders) + '<a href="/browse">Browse all categories</a></section>';
    }
    const path = key === 'home' ? '/' : key === 'directory' ? '/browse' : '/browse/' + key;
    return new HTMLRewriter()
        .on('html', {element:e => e.setAttribute('data-public-catalog','')})
        .on('head', {element:e => e.prepend(meta(origin + path, intro), {html:true})})
        .on('title', {element:e => e.setInnerContent(title)})
        .on('#view-root', {element:e => e.setInnerContent(body, {html:true})})
        .on('.main-footer', {element:e => e.prepend('<a href="/browse">Browse all categories</a>', {html:true})})
        .transform(await shell(env, origin, '/'));
}

let folderIndex;
const downloadIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="/icons/download.svg#download"></use></svg>';
async function downloadFolders(env, origin) {
    if (!folderIndex) {
        const response = await env.ASSETS.fetch(new URL('/data/download-folders.json', origin));
        if (!response.ok) return {};
        folderIndex = await response.json();
    }
    return folderIndex;
}

async function downloadAction(env, origin, id) {
    const folder = (await downloadFolders(env,origin))[id];
    if (!folder) return '';
    return '<a class="btn-action download-link" href="https://a.111477.xyz/movies/' + esc(folder) +
        '" target="_blank" rel="noopener noreferrer" title="Open download folder in a new tab">' +
        downloadIcon + 'Download</a>';
}

export function titleMetadata(origin, type, id) {
    return cached(origin, 'metadata/' + type + '/' + id, async () => {
        const item = await tmdb('/' + type + '/' + id, {});
        return item ? Response.json({...media(item,type), description:item.overview || ''}) : notFound();
    });
}

async function titlePage(env, url, type, id, legacy) {
    const info = await titleMetadata(url.origin, type, id);
    if (!info.ok) return info;
    const item = await info.json();
    if (legacy || url.pathname !== item.path) {
        const dest = new URL(item.path, url);
        if (type === 'tv') for (const k of ['season','episode']) {
            const n = url.searchParams.get(k);
            if (/^\d{1,4}$/.test(n)) dest.searchParams.set(k,n);
        }
        return Response.redirect(dest, 301);
    }
    return cached(url.origin, release(env) + '/html/' + type + '/' + id, async () => {
        const year = item.year ? ' (' + item.year + ')' : '';
        const download = type === 'movie' ? await downloadAction(env, url.origin, id) : '';
        const schema = JSON.stringify({'@context':'https://schema.org', '@type':type === 'movie' ? 'Movie' : 'TVSeries',
            name:item.title, description:item.description, url:url.origin + item.path,
            image:item.poster ? 'https://image.tmdb.org/t/p/w500' + item.poster : undefined
        }).replace(/</g, '\\u003c');
        return new HTMLRewriter()
            .on('.action-buttons', {element:e => e.append(download, {html:true})})
            .on('html', {element:e => {e.setAttribute('data-public-catalog',''); e.setAttribute('data-media-type',type); e.setAttribute('data-tmdb-id',id);}})
            .on('head', {element:e => e.prepend(meta(url.origin + item.path, item.description) + '<script type="application/ld+json">' + schema + '</script>', {html:true})})
            .on('title', {element:e => e.setInnerContent(item.title + year + ' | Vlix')})
            .on('#media-title', {element:e => e.setInnerContent(item.title)})
            .on('#media-year', {element:e => e.setInnerContent(item.year)})
            .on('#media-desc', {element:e => e.setInnerContent(item.description)})
            .transform(await shell(env, url.origin, '/stream'));
    });
}

function xml(index, urls) {
    const root = index ? 'sitemapindex' : 'urlset', tag = index ? 'sitemap' : 'url';
    return new Response('<?xml version="1.0" encoding="UTF-8"?><' + root + ' xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
        urls.map(u => '<' + tag + '><loc>' + esc(u) + '</loc></' + tag + '>').join('') + '</' + root + '>', {headers:{'Content-Type':'application/xml; charset=utf-8'}});
}

function playerRoute(url) {
    const legacy = url.pathname === '/stream' || url.pathname === '/stream.html';
    const match = /^\/(movies|tv)\/(?:[^/]{1,1000}-)?([1-9]\d{0,9})\/?$/.exec(url.pathname);
    const id = legacy ? url.searchParams.get('tmdbId') || url.searchParams.get('tmdb') : match?.[2];
    const type = legacy ? url.searchParams.get('type') : match?.[1] === 'movies' ? 'movie' : 'tv';
    return /^[1-9]\d{0,9}$/.test(id) && ['movie','tv'].includes(type) ? {id,type,legacy} : null;
}

export async function publicCatalog(request, env) {
    const url = new URL(request.url), path = url.pathname;
    if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
    let response;
    try {
        if (path === '/index.html') return Response.redirect(new URL('/',url),301);
        if (path === '/' || path === '/browse' || path.startsWith('/browse/')) {
            const key = path === '/' ? 'home' : path === '/browse' ? 'directory' : path.slice(8);
            if (path.startsWith('/browse/') && !feeds.has(key)) return notFound();
            response = await cached(url.origin, release(env) + '/html/feeds/' + key, () => listing(env,url.origin,key));
        } else if (path === '/sitemap.xml') {
            response = xml(true, ['pages',...feeds.keys()].map(k => url.origin + '/sitemaps/' + k + '.xml'));
        } else if (path.startsWith('/sitemaps/')) {
            const k = /^\/sitemaps\/([a-z0-9-]+)\.xml$/.exec(path)?.[1];
            if (k !== 'pages' && !feeds.has(k)) return notFound();
            response = await cached(url.origin,release(env) + '/xml/' + k, async () => xml(false, (k === 'pages'
                ? ['/','/donate','/browse',...[...feeds.keys()].map(f => '/browse/' + f)]
                : (await feed(url.origin, env, k)).map(item => item.path)).map(p => url.origin + p)));
        } else {
            const route = playerRoute(url);
            if (!route) return notFound();
            response = await titlePage(env, url, route.type, route.id, route.legacy);
        }
    } catch (error) {
        console.error('Public catalog request failed', url.pathname, error.message);
        // Keep the interactive homepage usable during an upstream outage. Crawlers will retry the 503.
        const route = playerRoute(url);
        let fallback = null;
        if (path === '/') fallback = await shell(env,url.origin,'/');
        if (route) {
            fallback = new HTMLRewriter()
                .on('html', {element:e => {e.setAttribute('data-tmdb-id',route.id); e.setAttribute('data-media-type',route.type);}})
                .on('head', {element:e => e.prepend('<base href="/">', {html:true})})
                .transform(await shell(env,url.origin,'/stream'));
        }
        return new Response(request.method === 'HEAD' ? null : fallback?.body || 'Catalog temporarily unavailable.', {
            status:503, headers:{'Retry-After':'60','Cache-Control':'no-store','Content-Type':fallback ? 'text/html; charset=utf-8' : 'text/plain'}
        });
    }
    const result = new Response(request.method === 'HEAD' ? null : response.body, response);
    if (response.ok) result.headers.set('Cache-Control','public, max-age=300, s-maxage=' + day);
    return result;
}
