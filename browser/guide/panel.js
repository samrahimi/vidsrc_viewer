import { readTurns, send, onThreadChange, resume, compactLater, complete } from './thread.js';

const paths = {
    guide: '<path d="M12 2.5c.8 5.8 3.7 8.7 9.5 9.5-5.8.8-8.7 3.7-9.5 9.5-.8-5.8-3.7-8.7-9.5-9.5 5.8-.8 8.7-3.7 9.5-9.5Z"/><path d="m18.5 3.5 2 2m-1-3v4"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    send: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
    play: '<path d="m8 5 11 7-11 7z"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
    heart: '<path d="M20.5 5.8a5.1 5.1 0 0 0-7.2 0L12 7.1l-1.3-1.3a5.1 5.1 0 0 0-7.2 7.2l8.5 8 8.5-8a5.1 5.1 0 0 0 0-7.2Z"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16m10-16v16M3 9h4m-4 6h4m10-6h4m-4 6h4"/>'
};
const icon = name => '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
function node(tag, className, text) {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
}

const mobile = matchMedia('(max-width: 900px), (pointer: coarse) and (max-height: 550px)');
const launcher = node('button', 'guide-launch');
launcher.type = 'button';
launcher.setAttribute('aria-label', 'Open Vlix Guide');
launcher.setAttribute('aria-controls', 'vlix-guide');
launcher.innerHTML = icon('guide') + '<span>Ask Vlix</span>';
const desktopSlot = document.querySelector('.header-actions, .header-nav .nav-right');
const panel = node('aside', 'guide-panel');
panel.id = 'vlix-guide';
panel.setAttribute('aria-label', 'Vlix Guide');
panel.innerHTML = `
    <div class="guide-grip" role="separator" aria-label="Resize guide" aria-orientation="vertical" tabindex="0"></div>
    <header class="guide-head">
        <span class="guide-brand-mark">${icon('guide')}</span>
        <h2>Vlix<span>.</span> <b>Guide</b></h2>
        <button class="guide-close" type="button" aria-label="Close guide">${icon('close')}</button>
    </header>
    <div class="guide-log" aria-label="Conversation" tabindex="0"></div>
    <section class="guide-about" aria-label="Questions about this title" hidden></section>
    <form class="guide-composer">
        <label class="guide-input-label" for="guide-input">Message Vlix Guide</label>
        <div class="guide-input-box">
            <textarea id="guide-input" rows="1" maxlength="4000" placeholder="Ask about a movie or show…"></textarea>
            <button class="guide-send" type="submit" aria-label="Send message">${icon('send')}</button>
        </div>
        <div class="guide-verification"></div>
        <div class="guide-feedback" role="alert"></div>
        <span class="guide-input-label guide-announcement" role="status"></span>
    </form>`;
document.body.append(panel);
const log = panel.querySelector('.guide-log');
const composer = panel.querySelector('form');
const input = panel.querySelector('textarea');
const feedback = panel.querySelector('.guide-feedback');
const submit = panel.querySelector('.guide-send');
const close = panel.querySelector('.guide-close');
const grip = panel.querySelector('.guide-grip');

const prefix = 'vlix.guide.';
const read = (key, storage = localStorage) => storage.getItem(prefix + key);
const save = (key, value, storage = localStorage) => storage.setItem(prefix + key, value);
let width = Number(read('width')) || 408;
let open = false;
let pending = false;
let sending = false;
let renderId = 0;
let visibleTurns = Math.max(36, Number(read('visibleTurns', sessionStorage)) || 36);
let autoScroll = true;
let scrollGap = Number(read('scrollGap', sessionStorage)) || 0;
input.value = read('draft', sessionStorage) || '';

const about = panel.querySelector('.guide-about');
let suggestionsRequest;
let suggestionsTimer;
let suggestedFor = '';
function showQuestions(media, questions) {
    about.replaceChildren(node('h3', '', 'Ask about ' + media.title));
    for (const question of questions) {
        const button = node('button', '', question);
        button.type = 'button';
        button.disabled = pending || sending;
        button.onclick = () => ask(question);
        about.append(button);
    }
}
function updateQuestions(retry = false) {
    const media = window.VlixGuideTitle.current;
    const key = media ? media.type + ':' + media.id : '';
    if (key === suggestedFor && !retry) return;
    clearTimeout(suggestionsTimer);
    suggestionsRequest?.abort();
    suggestionsRequest = null;
    suggestedFor = key;
    about.hidden = !media;
    panel.classList.toggle('has-title', !!media);
    if (!media) { about.replaceChildren(); return; }

    let recent = [];
    try { recent = JSON.parse(read('questions', sessionStorage) || '[]'); } catch { /* Use fresh suggestions. */ }
    recent = Array.isArray(recent) ? recent.filter(entry => entry && Array.isArray(entry.questions) &&
        entry.questions.length && entry.questions.every(question => typeof question === 'string') &&
        Date.now() - entry.time < 86400000) : [];
    const hit = recent.find(entry => entry.key === key);
    if (hit) { showQuestions(media, hit.questions); return; }
    showQuestions(media, ['What inspired ' + media.title + '?', 'What else should I watch if I like ' + media.title + '?']);
    const controller = new AbortController();
    suggestionsRequest = controller;
    suggestionsTimer = setTimeout(async () => {
        try {
            const {questions} = await complete({mode:'questions', type:media.type, id:media.id}, controller.signal);
            if (controller.signal.aborted || !Array.isArray(questions) || !questions.length) return;
            showQuestions(media, questions);
            save('questions', JSON.stringify([{key, time:Date.now(), questions}, ...recent.filter(e => e.key !== key)].slice(0,24)), sessionStorage);
        } catch {
            // The local questions remain clickable during verification or provider outages.
        } finally {
            if (suggestionsRequest === controller) suggestionsRequest = null;
        }
    }, 250);
}
window.addEventListener('vlix-title-change', () => updateQuestions());
window.addEventListener('vlix-open-guide', () => setOpen(true, true));

function fitWidth() {
    const max = Math.min(640, Math.floor(window.innerWidth * 0.47));
    const value = Math.min(max, Math.max(320, width));
    document.documentElement.style.setProperty('--guide-width', value + 'px');
    grip.setAttribute('aria-valuemin', '320');
    grip.setAttribute('aria-valuemax', String(max));
    grip.setAttribute('aria-valuenow', String(value));
}
function storeScroll() {
    if (!open || !log.clientHeight) return;
    scrollGap = Math.max(0, log.scrollHeight - log.clientHeight - log.scrollTop);
    save('scrollGap', scrollGap, sessionStorage);
}
function restoreScroll() {
    log.scrollTop = log.scrollHeight - log.clientHeight - scrollGap;
}
function setOpen(value, focus = false) {
    if (!value && open) storeScroll();
    open = value;
    panel.hidden = !value;
    launcher.setAttribute('aria-expanded', String(value));
    document.documentElement.classList.toggle('guide-open', value);
    if (!mobile.matches) save('open', value ? '1' : '0');
    if (value) {
        if (window.VlixGuideTitle.current && !suggestionsRequest) updateQuestions(true);
        restoreScroll();
        resume().catch(report);
        compactLater();
        if (focus) (mobile.matches ? close : input).focus({preventScroll: true});
    } else if (focus) launcher.focus({preventScroll: true});
    for (const el of document.querySelectorAll('.app-container, .main-container, #modal-overlay')) {
        el.inert = mobile.matches && value;
    }
}
function layout() {
    (mobile.matches ? document.body : desktopSlot).append(launcher);
    panel.setAttribute('role', mobile.matches ? 'dialog' : 'complementary');
    if (mobile.matches) panel.setAttribute('aria-modal', 'true'); else panel.removeAttribute('aria-modal');
    fitWidth();
    setOpen(!mobile.matches && read('open') === '1');
}
launcher.onclick = () => setOpen(!open, true);
close.onclick = () => setOpen(false, true);
mobile.addEventListener('change', layout);
window.addEventListener('resize', fitWidth);
window.addEventListener('pagehide', storeScroll);
window.addEventListener('pageshow', e => {
    if (e.persisted) { input.value = read('draft', sessionStorage) || ''; layout(); refresh(); }
});
window.addEventListener('hashchange', () => { if (mobile.matches) setOpen(false); });
document.addEventListener('keydown', e => {
    if (open && e.key === 'Escape' && (mobile.matches || panel.contains(document.activeElement))) {
        e.preventDefault(); setOpen(false, true);
    }
});
panel.addEventListener('keydown', e => {
    if (!mobile.matches || !open || e.key !== 'Tab') return;
    const focusable = [...panel.querySelectorAll('button:not(:disabled), a[href], textarea, [tabindex="0"]')].filter(el => el.getClientRects().length);
    const first = focusable[0], last = focusable.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

grip.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    document.documentElement.classList.add('guide-resizing');
});
grip.addEventListener('pointermove', e => {
    if (!grip.hasPointerCapture(e.pointerId)) return;
    width = window.innerWidth - e.clientX; fitWidth();
});
grip.addEventListener('lostpointercapture', () => {
    document.documentElement.classList.remove('guide-resizing');
    width = Number(grip.getAttribute('aria-valuenow')); save('width', width);
});
grip.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); width = Number(grip.getAttribute('aria-valuenow')) + (e.key === 'ArrowLeft' ? 24 : -24);
    fitWidth(); save('width', grip.getAttribute('aria-valuenow'));
});

function syncComposer() {
    about.querySelectorAll('button').forEach(button => { button.disabled = pending || sending; });
    submit.disabled = pending || sending || !input.value.trim();
    input.style.height = 'auto';
    input.style.height = Math.min(128, input.scrollHeight) + 'px';
}
function report(error) { feedback.textContent = error?.message || String(error); }
async function ask(text, retryId) {
    if (sending || pending || !text.trim()) return;
    sending = true; autoScroll = true; scrollGap = 0; feedback.textContent = ''; syncComposer();
    try {
        await send(text, retryId);
        if (!retryId) { input.value = ''; save('draft', '', sessionStorage); }
        await refresh();
    } catch (error) { report(error); }
    finally { sending = false; syncComposer(); }
}
composer.onsubmit = e => { e.preventDefault(); ask(input.value); };
input.addEventListener('input', () => { save('draft', input.value, sessionStorage); syncComposer(); });
input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); composer.requestSubmit(); }
});
log.addEventListener('scroll', () => { storeScroll(); autoScroll = scrollGap < 48; }, {passive: true});

function welcome() {
    const wrap = node('section', 'guide-welcome');
    wrap.innerHTML = `<div class="guide-cinema" aria-hidden="true">
        <div class="guide-reel">
            <img src="https://image.tmdb.org/t/p/w185/lxM6kqilAdpdhqUl2biYp5frUxE.jpg" alt="">
            <img src="https://image.tmdb.org/t/p/w185/jFTVD4XoWQTcg7wdyJKa8PEds5q.jpg" alt="">
            <img src="https://image.tmdb.org/t/p/w185/eyWICPcxOuTcDDDbTMOZawoOn8d.jpg" alt="">
        </div></div>
        <h3>What are we<br><em>watching?</em></h3>
        <p>Find a film from a half-remembered scene, or get a pick that fits your taste.</p>`;
    const prompts = [
        ['film', 'More like The Meg', 'What are some shark movies similar to The Meg?'],
        ['search', 'Find a half-remembered movie', 'Help me identify a movie from a scene I remember.'],
        ['heart', 'Pick from my taste', 'Based on my favorites and watch history, what should I watch next?']
    ];
    for (const [name, label, question] of prompts) {
        const button = node('button', 'guide-prompt');
        button.type = 'button'; button.innerHTML = icon(name);
        button.append(node('span', '', label)); button.insertAdjacentHTML('beforeend', icon('arrow'));
        button.onclick = () => ask(question); wrap.append(button);
    }
    return wrap;
}

function syncGuideBookmark(button, list) {
    const saved = list.some(item => VlixBookmarks.matches(item, button.dataset.id, button.dataset.type));
    button.setAttribute('aria-pressed', String(saved));
    button.title = (saved ? 'Remove ' : 'Save ') + button.dataset.title + (saved ? ' from My List' : ' to My List');
    button.setAttribute('aria-label', button.title);
}
window.addEventListener('vlix-bookmarks-changed', () => {
    const list = VlixBookmarks.all();
    panel.querySelectorAll('.guide-bookmark').forEach(button => syncGuideBookmark(button, list));
});

function card(pick) {
    const tile = node('div', 'guide-result');
    const link = node('a', 'guide-card');
    link.href = VlixUrls.player(pick.type, pick.id, pick.title, pick.year);
    link.setAttribute('aria-label', 'Watch ' + pick.title + ' (' + pick.year + ')');
    const poster = node('span', 'guide-poster');
    poster.innerHTML = icon('film');
    if (/^\/[\w.-]+$/.test(pick.poster || '')) {
        const image = new Image(); image.src = 'https://image.tmdb.org/t/p/w185' + pick.poster;
        image.alt = ''; image.loading = 'lazy'; image.onerror = () => image.remove(); poster.append(image);
    }
    const content = node('span', 'guide-card-copy');
    content.append(node('span', 'guide-meta', [pick.type === 'tv' ? 'TV show' : 'Movie', pick.year].filter(Boolean).join(' · ')),
        node('strong', '', pick.title), node('span', 'guide-reason', pick.reason));
    const play = node('span', 'guide-play'); play.innerHTML = icon('play');
    poster.append(play);
    VlixDownloads.markTile(poster, pick.type, pick.id, link);
    link.append(poster, content);
    const bookmark = node('button', 'guide-bookmark');
    bookmark.type = 'button';
    Object.assign(bookmark.dataset, {id: pick.id, type: pick.type, title: pick.title});
    bookmark.innerHTML = '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><use href="icons/bookmark.svg#bookmark"></use></svg>';
    bookmark.onclick = () => VlixBookmarks.toggle({
        id: pick.id, title: pick.title, year: pick.year, poster_path: pick.poster,
        vote_average: pick.vote_average, genre_ids: pick.genre_ids
    }, pick.type);
    syncGuideBookmark(bookmark, VlixBookmarks.all());
    tile.append(link, bookmark);
    return tile;
}

function renderTurn(turn, last) {
    const group = node('section', 'guide-turn');
    group.append(node('p', 'guide-question', turn.question));
    const byline = node('div', 'guide-byline'); byline.innerHTML = icon('guide'); byline.append('Vlix Guide');
    group.append(byline);
    if (turn.state === 'pending') {
        const busy = node('p', 'guide-thinking', 'Finding your answer…'); busy.setAttribute('role', 'status');group.append(busy);
    } else if (turn.state === 'error') {
        group.append(node('p', 'guide-error', turn.error));
        if (last) { const retry = node('button', 'guide-retry', 'Try again'); retry.onclick = () => ask(turn.question, turn.id); group.append(retry); }
    } else if (turn.answer) {
        group.append(node('p', 'guide-answer', turn.answer.text));
        for (const pick of turn.answer.picks) group.append(card(pick));
    }
    return group;
}
async function refresh() {
    const request = ++renderId;
    const {turns, hasOlder} = await readTurns(visibleTurns);
    if (request !== renderId) return;
    const wasPending = pending;
    pending = turns.some(t => t.state === 'pending');
    const gap = autoScroll ? 0 : scrollGap;
    log.replaceChildren(...(turns.length ? turns.map((t, i) => renderTurn(t, i === turns.length - 1)) : [welcome()]));
    if (hasOlder) {
        const earlier = node('button', 'guide-earlier', 'Show earlier messages');
        earlier.onclick = () => {
            visibleTurns += 36;
            save('visibleTurns', visibleTurns, sessionStorage);
            autoScroll = false;
            refresh().catch(report);
        };
        log.prepend(earlier);
    }
    scrollGap = gap;
    if (open) restoreScroll();
    if (wasPending && !pending) panel.querySelector('.guide-announcement').textContent = 'Reply ready.';
    syncComposer();
}
updateQuestions();
layout();
autoScroll = scrollGap < 48;
onThreadChange(() => refresh().catch(report));
refresh().catch(report);
