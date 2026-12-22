// A stand-in for Mantiq's Stage on its test port, for Stage OS in the headless session: the event stream
// (/events) and the POSTs Stage OS sends, checked as the real Stage checks them (the page's Origin and x-stage: 1;
// anything else is refused) and recorded. Never the real Stage.
import http from 'node:http';

export function startFakeStage(port = 18796) {
    const clients = new Set();
    let snapshot = {cards: [], decisions: [], busy: false};
    const send = (res, name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    const posts = [];       // [{path, body, origin, xstage}]
    const answers = {};     // path -> the JSON to answer (default {ok: true})
    const files = {};       // /media/... -> bytes served
    // read-only API fixtures for native v4 places; as the real Stage since contract v1 (17 Dec): a licence, and nothing
    // new while the owner was away
    const json = {'/api/licence': {licensed: true, plan: 'owner', until: null, contract: 1}, '/away': {since: 0, seen: 0, items: []}};
    const server = http.createServer((req, res) => {
        if (req.method === 'GET' && req.url.startsWith('/events')) {
            res.writeHead(200, {'content-type': 'text/event-stream', 'cache-control': 'no-store'});
            send(res, 'snapshot', snapshot);
            clients.add(res);
            server.screens.push(req.url);
            req.on('close', () => clients.delete(res));
            return;
        }
        if (req.method === 'POST') {
            const chunks = [];
            req.on('data', c => chunks.push(c));
            req.on('end', () => {
                const raw = Buffer.concat(chunks);
                const path = req.url.split('?')[0];
                const origin = req.headers.origin ?? '';
                const ok = origin === `http://127.0.0.1:${port}` && req.headers['x-stage'] === '1';
                let body = null;
                try {
                    body = req.headers['content-type']?.includes('json') ? JSON.parse(raw.toString() || '{}') : raw;
                } catch {}
                posts.push({path, query: req.url.split('?')[1] ?? '', body, origin, xstage: req.headers['x-stage'] ?? null, ok,
                    type: req.headers['content-type'] ?? ''});
                if (!ok) {
                    res.writeHead(403, {'content-type': 'application/json'});
                    res.end(JSON.stringify({error: 'forbidden'}));
                    return;
                }
                // an answer may be a promise: a Stage that takes its time (a licence check asks the shop)
                Promise.resolve(typeof answers[path] === 'function' ? answers[path](body, new URLSearchParams(req.url.split('?')[1] ?? '')) : answers[path] ?? {ok: true}).then(a => {
                    // {__status: 409, error: '...'}: a refusal, as the real Stage answers one
                    const {__status: status = 200, ...reply} = a && typeof a === 'object' ? a : {value: a};
                    res.writeHead(status, {'content-type': 'application/json'});
                    res.end(JSON.stringify(a && typeof a === 'object' ? reply : a));
                });
            });
            return;
        }
        const read = req.method === 'GET' ? json[req.url.split('?')[0]] : undefined;
        if (read !== undefined) {
            res.writeHead(200, {'content-type': 'application/json'});
            res.end(JSON.stringify(typeof read === 'function' ? read(new URLSearchParams(req.url.split('?')[1] ?? '')) : read));
            return;
        }
        const file = req.method === 'GET' ? files[req.url.split('?')[0]] : null;
        if (file) {
            const path = req.url.split('?')[0];
            const type = path === '/' || path.endsWith('.html') ? 'text/html; charset=utf-8'
                : path.endsWith('.png') ? 'image/png' : path.endsWith('.wav') ? 'audio/wav' : 'application/octet-stream';
            res.writeHead(200, {'content-type': type});
            res.end(file);
            return;
        }
        res.writeHead(404);
        res.end();
    });
    server.requests = [];
    server.screens = [];
    server.agents = [];   // [path, user agent]: the viewer says it is Stage OS (18 Dec)
    server.on('request', req => {server.requests.push(`${req.method} ${req.url}`); server.agents.push([req.url, req.headers['user-agent'] ?? '']);});
    return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({
        port,
        clients,
        snapshot() { return structuredClone(snapshot); },
        set(s) { snapshot = {...snapshot, ...s}; for (const c of clients) send(c, 'snapshot', snapshot); },
        event(name, data) { for (const c of clients) send(c, name, data); },
        requests: server.requests,
        agents: server.agents,
        screens: server.screens,
        posts,
        answers,
        files,
        json,
        close() { for (const c of clients) c.destroy(); return new Promise(r => server.close(r)); },
    })));
}
