import {titleMetadata} from './catalog.js';
import {json} from './chat-protection.js';

const model = 'deepseek/deepseek-v4.1-flash-1017';

export async function titleQuestions(body, env, origin) {
    const {type,id} = body;
    if (!['movie','tv'].includes(type) || !Number.isSafeInteger(id) || id < 1 || id > 9999999999) {
        return json({error:'Invalid title.'},400);
    }
    const key = new Request(origin + '/__guide_questions/v1/' + type + '/' + id);
    try {
        const hit = await caches.default.match(key);
        if (hit) return json(await hit.json());
        const response = await titleMetadata(origin,type,id);
        if (!response.ok) return json({error:'Title unavailable.'},response.status);
        const {title,year,description} = await response.json();
        const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method:'POST', signal:AbortSignal.timeout(15000),
            headers:{Authorization:'Bearer ' + env.OPENROUTER_API_KEY,'Content-Type':'application/json','HTTP-Referer':'https://vlix.ai','X-OpenRouter-Title':'Vlix Guide'},
            body:JSON.stringify({
                model, reasoning:{effort:'none'}, max_tokens:240,
                messages:[
                    {role:'system',content:'Write three short, distinct, spoiler-free questions a viewer could ask about this title. Ground them in the title and supplied synopsis. Use specific names or themes when useful. Consider real-life inspiration, a series, or related viewing without assuming a real person or sequel exists. Each question must stand on its own. Return JSON with a questions array of three strings.'},
                    {role:'user',content:JSON.stringify({type,title,year,synopsis:description})}
                ],
                tools:[{type:'openrouter:web_search'}], response_format:{type:'json_object'}
            })
        });
        if (!upstream.ok) return json({error:'Suggestions temporarily unavailable.'},502);
        const data = await upstream.json();
        const parsed = JSON.parse(data.choices[0].message.content);
        if (!Array.isArray(parsed.questions)) throw Error('Invalid questions');
        const questions = [...new Set(parsed.questions.filter(q => typeof q === 'string').map(q => q.trim())
            .filter(q => q.length >= 8 && q.length <= 180 && q.endsWith('?')))].slice(0,3);
        if (questions.length !== 3) throw Error('Invalid questions');
        await caches.default.put(key,Response.json({questions},{headers:{'Cache-Control':'public, max-age=86400'}}));
        return json({questions});
    } catch {
        return json({error:'Suggestions temporarily unavailable.'},503);
    }
}
