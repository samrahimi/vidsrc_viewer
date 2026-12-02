const headers = {'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow'};
export function json(value, status = 200, extra = {}) {
    return Response.json(value, {status, headers: {...headers, ...extra}});
}

export function isCrawler(request) {
    return Boolean(request.cf?.verifiedBotCategory || request.cf?.botManagement?.verifiedBot)
        || /bot\b|crawler|spider|headlesschrome|google-extended|googleother|chatgpt-user|oai-searchbot|claude-(searchbot|user)|perplexity-user|facebookexternalhit|meta-external|bytespider|applebot/i.test(request.headers.get('User-Agent') || '');
}

export async function protectApi(request, env, url) {
    if (isCrawler(request)) return json({error: 'Automated chat access is disabled.'}, 403);
    if (request.method !== 'POST') return json({error: 'Use POST.'}, 405, {Allow: 'POST'});
    if (request.headers.get('Origin') !== url.origin) return json({error: 'Open the guide from Vlix.'}, 403);
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    if (!env.CHAT_LIMIT) return json({error: 'Chat protection is unavailable.'}, 503);
    if (!(await env.CHAT_LIMIT.limit({key: ip})).success) {
        return json({error: 'Too many chat requests. Try again in a minute.'}, 429, {'Retry-After': '60'});
    }
    const token = request.headers.get('X-Guide-Verification');
    if (!token || token.length > 2048) return json({error: 'Chat verification is required.'}, 403);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const secret = local ? '1x0000000000000000000000000000000AA' : env.GUIDE_TURNSTILE_SECRET;
    if (!secret) return json({error: 'Chat verification is unavailable.'}, 503);
    try {
        const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({secret, response: token, remoteip: request.headers.get('CF-Connecting-IP') || undefined}),
            signal: AbortSignal.timeout(8000)
        });
        if (!res.ok) throw Error();
        const proof = await res.json();
        if (!proof.success || (!local && (url.hostname !== 'vlix.ai' || proof.hostname !== url.hostname || proof.action !== 'vlix_guide'))) {
            return json({error: 'Chat verification failed. Please try again.'}, 403);
        }
    } catch {
        return json({error: 'Chat verification is temporarily unavailable.'}, 503);
    }
}
