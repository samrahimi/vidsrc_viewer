window.VlixGuideTitle = {
    current: null,
    set(type, data) {
        this.current = data && data.id && (data.title || data.name) ? {
            id: Number(data.id), type, title: data.title || data.name,
            year: (data.release_date || data.first_air_date || '').slice(0, 4)
        } : null;
        window.dispatchEvent(new Event('vlix-title-change'));
    }
};
