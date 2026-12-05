// Load Cloudflare only when the open guide actually needs a model request.
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const sitekey = local ? '1x00000000000000000000AA' : '0x4AAAAAAGb9BANDOXRDan7Z';
let loading;

function loadWidget() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!loading) loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const fail = () => {
            clearTimeout(timer);
            loading = null;
            script.remove();
            reject(Error('Could not load chat verification. Please try again.'));
        };
        const timer = setTimeout(fail, 20000);
        window.vlixGuideVerificationReady = () => {
            clearTimeout(timer);
            resolve(window.turnstile);
        };
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=vlixGuideVerificationReady';
        script.onerror = fail;
        document.head.append(script);
    });
    return loading;
}

export async function verificationToken(signal) {
    signal?.throwIfAborted();
    const api = await loadWidget();
    signal?.throwIfAborted();
    const container = document.createElement('div');
    document.querySelector('.guide-verification').append(container);
    let widget, timer, abort;
    try {
        return await new Promise((resolve, reject) => {
            abort = () => reject(signal.reason);
            signal?.addEventListener('abort', abort, {once:true});
            const failed = () => reject(Error('Chat verification expired or failed. Please try again.'));
            timer = setTimeout(failed, 110000);
            widget = api.render(container, {sitekey, action: 'vlix_guide', appearance: 'interaction-only',
                size: 'flexible', retry: 'never', callback: resolve, 'error-callback': failed, 'timeout-callback': failed});
        });
    } finally {
        clearTimeout(timer);
        if (abort) signal?.removeEventListener('abort', abort);
        if (widget != null) api.remove(widget);
        container.remove();
    }
}
