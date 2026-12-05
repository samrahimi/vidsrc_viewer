// Shared by the listing screens and the public HTML feeds.
const COLLECTIONS = {
    'downloads': { title: '4K Downloads', type: 'movie' },
    'trending': { title: 'Trending This Week', path: '/trending/all/week' },
    'top10-movies': { title: 'Top 10 Movies Today', path: '/trending/movie/day', type: 'movie', top10: true },
    'top10-tv': { title: 'Top 10 Shows Today', path: '/trending/tv/day', type: 'tv', top10: true },
    'trending-movies': { title: 'Trending Movies', path: '/trending/movie/week', type: 'movie' },
    'trending-tv': { title: 'Trending Shows', path: '/trending/tv/week', type: 'tv' },
    'popular-movies': { title: 'Popular Movies', path: '/movie/popular', type: 'movie' },
    'popular-tv': { title: 'Popular TV Shows', path: '/tv/popular', type: 'tv' },
    'now-playing': { title: 'New in Theaters', path: '/movie/now_playing', type: 'movie' },
    'on-the-air': { title: 'New Episodes This Week', path: '/tv/on_the_air', type: 'tv' },
    'top-rated-movies': { title: 'Critically Acclaimed Movies', path: '/movie/top_rated', type: 'movie' },
    'top-rated-tv': { title: 'Critically Acclaimed TV', path: '/tv/top_rated', type: 'tv' }
};

// TMDB genre IDs differ between movies and TV, so each tab has its own list (in display order).
const MOVIE_GENRES = [28, 35, 53, 878, 27, 18, 16, 10749, 80, 12, 14, 10751, 9648, 99, 36, 10752, 10402, 37];
const TV_GENRES = [10759, 35, 80, 18, 10765, 9648, 16, 10764, 99, 10751, 10762, 10768, 37];

// Rows for each browse page. Strings are collection keys; [type, genreId] pairs are genre rows.
const PAGES = {
    home: {
        hero: { path: '/trending/all/week' },
        rows: ['top10-movies', 'trending', 'popular-movies', 'popular-tv', 'top10-tv', 'now-playing', 'on-the-air',
            ['movie', 28], ['tv', 35], 'top-rated-movies', ['movie', 27], ['tv', 80], ['movie', 878], ['tv', 10765],
            'top-rated-tv', ['movie', 35], ['movie', 16], ['tv', 99]]
    },
    movies: {
        hero: { path: '/trending/movie/day', type: 'movie' },
        genres: { type: 'movie', ids: MOVIE_GENRES },
        rows: ['top10-movies', 'downloads', 'popular-movies', 'now-playing', 'trending-movies', 'top-rated-movies',
            ...MOVIE_GENRES.map(id => ['movie', id])]
    },
    tv: {
        hero: { path: '/trending/tv/day', type: 'tv' },
        genres: { type: 'tv', ids: TV_GENRES },
        rows: ['top10-tv', 'popular-tv', 'on-the-air', 'trending-tv', 'top-rated-tv',
            ...TV_GENRES.map(id => ['tv', id])]
    }
};

globalThis.VlixBrowse = { COLLECTIONS, PAGES, MOVIE_GENRES, TV_GENRES };
