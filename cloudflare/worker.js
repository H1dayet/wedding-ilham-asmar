// Runs only for the page itself and the song (see run_worker_first in wrangler.jsonc).
//
// 1) Link previews per family. WhatsApp and Telegram read the og: tags without running any script,
//    so ?from=gadimbayli / ?from=asadov get their own title, text and image here, on the server.
// ponytail: family names repeated from CONFIG in index.html; keep both in step
const FAMILIES = {
  gadimbayli: { az: 'Qədimbəyli ailəsi', ru: 'семья Гадимбейли', en: 'the Gadimbayli family' },
  asadov: { az: 'Əsədovlar ailəsi', ru: 'семья Асадовых', en: 'the Asadov family' },
};
function familyPreview(res, key) {
  const f = FAMILIES[key];
  const text = `27.01.2027 · Sapfir Saray, Bakı. Hörmətlə, ${f.az} · С уважением, ${f.ru} · With love, ${f.en}.`;
  const set = (value) => ({ element: (el) => el.setAttribute('content', value) });
  return new HTMLRewriter()
    .on('meta[property="og:title"]', set(`İlham & Əsmər · Toy dəvətnaməsi · ${f.az}`))
    .on('meta[property="og:description"]', set(text))
    .on('meta[name="description"]', set(text))
    .on('meta[property="og:url"]', set(`https://huselabs.az/ilham-asmar/?from=${key}`))
    .on('meta[property="og:image"]', set(`https://huselabs.az/ilham-asmar/assets/og-${key}.jpg?v=2`))
    .transform(res);
}

// 2) Range requests for the song.
// iPhone Safari plays <video> only if the server answers Range requests with 206 Partial Content;
// Cloudflare's static assets reply 200 with the whole file, so Safari would refuse the video.
// ponytail: buffers the whole file per request; fine for the ~1 MB clip and ~3 MB song, stream it if videos get big
export default {
  async fetch(request, env) {
    const res = await env.ASSETS.fetch(request);
    const key = new URL(request.url).searchParams.get('from');
    if (Object.hasOwn(FAMILIES, key) && res.headers.get('Content-Type')?.startsWith('text/html')) return familyPreview(res, key);

    const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
    if (!m || res.status !== 200) return res;

    const body = await res.arrayBuffer();
    const size = body.byteLength;
    let start;
    let end;
    if (m[1] === '') {                       // "bytes=-500": the last 500 bytes
      start = Math.max(0, size - Number(m[2]));
      end = size - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    const headers = new Headers(res.headers);
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    headers.set('Accept-Ranges', 'bytes');
    return new Response(body.slice(start, end + 1), { status: 206, headers });
  },
};
