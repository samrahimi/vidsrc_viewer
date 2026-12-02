// Shared by the catalog, playback pages, and Guide. Preserve the existing My List format.
window.VlixBookmarks = (() => {
    const key = 'vidsrc_favorites';
    const changed = () => window.dispatchEvent(new Event('vlix-bookmarks-changed'));
    const all = () => JSON.parse(localStorage.getItem(key) || '[]');
    function matches(item, id, type) {
        const savedType = item.media_type || item.type;
        return String(item.id) === String(id) && (!type || !savedType || savedType === type);
    }
    function toggle(item, type) {
        const list = all();
        const index = list.findIndex(entry => matches(entry, item.id, type));
        if (index < 0) list.push({...item, type, media_type: type, timestamp: Date.now()});
        else list.splice(index, 1);
        localStorage.setItem(key, JSON.stringify(list));
        changed();
        return index < 0;
    }
    function clear() { localStorage.removeItem(key); changed(); }
    window.addEventListener('storage', event => {
        if (event.storageArea === localStorage && (event.key === key || event.key === null)) changed();
    });
    window.addEventListener('pageshow', event => { if (event.persisted) changed(); });
    return {all, matches, toggle, clear};
})();
