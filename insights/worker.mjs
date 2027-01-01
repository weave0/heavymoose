import catalog from '../listen/catalog.json' with {type:'json'};
const tracks = new Set(catalog.tracks.map(song => song.id));
const result = status => new Response(null, {status});
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/room-event' || request.method !== 'POST') return result(404);
    if (url.origin !== 'https://listen.heavymoose.com' ||
        request.headers.get('Origin') !== url.origin) return result(403);
    if (request.headers.get('Content-Type') !== 'application/json' ||
        !(Number(request.headers.get('Content-Length')) > 0 &&
          Number(request.headers.get('Content-Length')) <= 512)) return result(400);
    const data = await request.json().catch(() => null);
    if (!data || Object.keys(data).length !== 3) return result(400);
    const {event, kind, track} = data;
    if (typeof event !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(event) ||
        !(kind === 'open' ? track === '' :
          ['start','listen','error','background_error'].includes(kind) && tracks.has(track))) return result(400);
    await env.DB.prepare("INSERT OR IGNORE INTO receipts VALUES (?,date('now'),?,?)")
      .bind(event, kind, track).run();
    return result(204);
  },
  async scheduled(_, env) {
    await env.DB.prepare("DELETE FROM receipts WHERE day < date('now','-1 day')").run();
  }
};
