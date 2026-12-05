import { verificationToken } from './verification.js';
import { resolvePicks, viewerContext } from './catalog.js';

const database = new Promise((resolve, reject) => {
    const request = indexedDB.open('vlix-guide', 1);
    request.onupgradeneeded = () => {
        request.result.createObjectStore('turns', {keyPath: 'id', autoIncrement: true}).createIndex('state', 'state');
        request.result.createObjectStore('memory');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

function result(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function transaction(stores, mode, action) {
    const db = await database;
    const tx = db.transaction(stores, mode);
    const done = new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error || Error('Could not save the conversation.'));
    });
    const [value] = await Promise.all([action(tx), done]);
    return value;
}

const changes = new EventTarget();
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('vlix-guide') : null;
function changed() {
    changes.dispatchEvent(new Event('change'));
    channel?.postMessage('change');
}
if (channel) channel.onmessage = () => changes.dispatchEvent(new Event('change'));
export function onThreadChange(callback) { changes.addEventListener('change', callback); }
export function readTurns(limit) {
    return transaction('turns', 'readonly', tx => new Promise((resolve, reject) => {
        const newest = [];
        const request = tx.objectStore('turns').openCursor(null, 'prev');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor || newest.length === limit) {
                resolve({turns: newest.reverse(), hasOlder: Boolean(cursor)});
                return;
            }
            newest.push(cursor.value);
            cursor.continue();
        };
    }));
}

export async function send(question, retryId) {
    const media = window.VlixGuideTitle.current;
    const text = question.trim();
    if (!text || text.length > 4000) throw Error('Use between 1 and 4,000 characters.');
    await transaction('turns', 'readwrite', async tx => {
        const store = tx.objectStore('turns');
        if (await result(store.index('state').getKey('pending'))) throw Error('A reply is already on its way.');
        if (retryId) {
            const last = (await result(store.openCursor(null, 'prev')))?.value;
            if (last?.id !== retryId || last.state !== 'error') throw Error('Send your question again to continue.');
            await result(store.put({...last, state: 'pending', error: ''}));
        } else {
            await result(store.add({question: text, media, state: 'pending'}));
        }
    });
    changed();
    resume();
}

function messagesFor(turns) {
    return turns.flatMap(t => {
        const subject = t.media ? 'Viewing ' + JSON.stringify(t.media) + '\n' : '';
        const messages = [{role: 'user', content: subject + t.question}];
        if (t.answer) messages.push({role: 'assistant', content: [t.answer.text, ...t.answer.picks.map(
            p => p.title + ' (' + p.year + ', ' + p.type + ', TMDB ' + p.id + '): ' + p.reason
        )].filter(Boolean).join('\n')});
        return messages;
    });
}

async function context() {
    return transaction(['turns', 'memory'], 'readonly', async tx => {
        const memory = await result(tx.objectStore('memory').get('summary')) || {through: 0, text: ''};
        const turns = await result(tx.objectStore('turns').getAll(IDBKeyRange.lowerBound(memory.through, true)));
        return {memory, turns};
    });
}

export async function complete(body, signal) {
    const token = await verificationToken(signal);
    const res = await fetch('/api/guide', {
        method: 'POST', headers: {'Content-Type': 'application/json', 'X-Guide-Verification': token}, body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25000)]) : AbortSignal.timeout(125000)
    });
    let data;
    try { data = await res.json(); } catch { throw Error('The guide could not reach the Worker. Please try again.'); }
    if (!res.ok) throw Error(data.error || 'The guide is unavailable. Please try again.');
    return data;
}

// Estimate tokens from UTF-8 so non-Latin messages also contribute to the budget.
const encoder = new TextEncoder();
const tokenEstimate = s => Math.ceil(encoder.encode(s).length / 3);
const budget = 8000;
const keepTurns = 4;

async function compact() {
    for (;;) {
        const {memory, turns} = await context();
        const completePrefix = turns.findIndex(t => t.state === 'pending');
        const settled = completePrefix < 0 ? turns : turns.slice(0, completePrefix);
        if (settled.length < 2 || tokenEstimate(JSON.stringify(messagesFor(settled)) + memory.text) < budget) return;
        // Keep recent dialogue verbatim, but a few very long turns can fill the budget on their own.
        let keep = Math.min(keepTurns, settled.length - 1);
        while (keep > 1 && tokenEstimate(JSON.stringify(messagesFor(settled.slice(-keep)))) > budget / 2) keep--;
        const older = [];
        let size = 0;
        for (const t of settled.slice(0, -keep)) {
            const cost = tokenEstimate(JSON.stringify(messagesFor([t])));
            if (older.length && size + cost > budget) break;
            older.push(t);
            size += cost;
        }
        const data = await complete({mode: 'summary', summary: memory.text, messages: messagesFor(older)});
        if (!data.summary?.trim()) return;
        await transaction('memory', 'readwrite', async tx => {
            const store = tx.objectStore('memory');
            const previous = await result(store.get('summary'));
            if ((previous?.through || 0) === memory.through) {
                await result(store.put({text: data.summary, through: older.at(-1).id}, 'summary'));
            }
        });
    }
}

let compacting = false;
export function compactLater() {
    if (compacting || !document.documentElement.classList.contains('guide-open')) return;
    compacting = true;
    exclusive('compact', compact).catch(() => {
        // A failed summary never replaces the last good checkpoint. Retry on the next turn or visit.
    }).finally(() => { compacting = false; });
}

function exclusive(name, action) {
    return navigator.locks ? navigator.locks.request('vlix-guide-' + name, action) : action();
}

let working = false;
export async function resume() {
    if (working) return;
    working = true;
    try {
        await exclusive('reply', async () => {
            for (;;) {
                const {memory, turns} = await context();
                const turn = turns.find(t => t.state === 'pending');
                if (!turn) break;
                let update;
                try {
                    const data = await complete({
                        mode: 'reply', summary: memory.text, context: viewerContext(turn.media),
                        messages: messagesFor(turns.filter(t => t.id <= turn.id))
                    });
                    const picks = await resolvePicks(data.picks);
                    let text = data.text;
                    if (data.picks.length && !picks.length) text = 'I couldn’t verify a matching title in TMDB. Do you remember the year, an actor, or another detail?';
                    update = {state: 'done', answer: {text, picks}};
                } catch (e) {
                    update = {state: 'error', error: e.message || 'Could not finish the reply.'};
                }
                await transaction('turns', 'readwrite', async tx => {
                    const store = tx.objectStore('turns');
                    if ((await result(store.get(turn.id)))?.state === 'pending') await result(store.put({...turn, ...update}));
                });
                changed();
                compactLater();
            }
        });
    } finally { working = false; }
}
