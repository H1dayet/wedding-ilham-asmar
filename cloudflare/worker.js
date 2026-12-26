// Runs for the page itself, the song, the RSVP form and the admin pages (see run_worker_first in wrangler.jsonc).
//   POST /ilham-asmar/api/rsvp            → saves one answer to D1, tagged with its family link
//   GET  /ilham-asmar/<admin>             → admin page; <admin> is a key of the ADMIN_PATHS secret (JSON),
//        /ilham-asmar/<admin>.csv            whose value says whose answers it shows: 'gadimbayli', 'asadov' or 'all'.
//   POST /ilham-asmar/<admin>/delete      → deletes one answer (only within that admin page's family)
// The secret keeps the admin links out of this public repo.
//
// 1) Link previews per family. WhatsApp and Telegram read the og: tags without running any script,
//    so ?from=gadimbayli / ?from=asadov get their own preview image here, on the server.
const PREFIX = '/ilham-asmar';
const FAMILIES = new Set(['gadimbayli', 'asadov']);
const FAMILY_NAME = { gadimbayli: 'Qədimbəyli ailəsi', asadov: 'Əsədovlar ailəsi', all: 'Hər iki ailə' };
function familyPreview(res, key) {
  // only the image differs (it carries the family name); title stays plain and there is no description text
  const set = (value) => ({ element: (el) => el.setAttribute('content', value) });
  const drop = { element: (el) => el.remove() };
  return new HTMLRewriter()
    .on('meta[property="og:title"]', set('İlham & Əsmər · Toy dəvətnaməsi'))
    .on('meta[property="og:description"]', drop)
    .on('meta[name="description"]', drop)
    .on('meta[property="og:url"]', set(`https://huselabs.az/ilham-asmar/?from=${key}`))
    .on('meta[property="og:image"]', set(`https://huselabs.az/ilham-asmar/assets/og-${key}.jpg?v=4`))
    .transform(res);
}

// 2) Range requests for the song.
// iPhone Safari plays <video> only if the server answers Range requests with 206 Partial Content;
// Cloudflare's static assets reply 200 with the whole file, so Safari would refuse the video.
// ponytail: buffers the whole file per request; fine for the ~1 MB clip and ~3 MB song, stream it if videos get big
export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === `${PREFIX}/api/rsvp`) {
      return request.method === 'POST' ? saveRsvp(request, env) : json({ ok: false }, 405);
    }
    const a = new RegExp(`^${PREFIX}/([\\w-]+)(\\.csv|/delete)?$`).exec(pathname);
    const scope = a && JSON.parse(env.ADMIN_PATHS || '{}')[a[1]];
    if (scope) return admin(request, env, scope, `${PREFIX}/${a[1]}`, a[2]);

    const res = await env.ASSETS.fetch(request);
    const key = new URL(request.url).searchParams.get('from');
    if (FAMILIES.has(key) && res.headers.get('Content-Type')?.startsWith('text/html')) return familyPreview(res, key);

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

// ---------- RSVP ----------
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// one guest = one name, however it's capitalised (İ/I/ı and ё/е folded)
const nameKey = (n) => n.toLowerCase().replace(/i̇/g, 'i').replace(/ı/g, 'i').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const familyLabel = (f) => FAMILY_NAME[f] || 'Ümumi link';

async function saveRsvp(request, env) {
  let f;
  try { f = await request.formData(); } catch { return json({ ok: false }, 400); }
  if (f.get('website')) return json({ ok: true });   // honeypot: only bots fill the hidden field
  const name = String(f.get('name') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const attending = f.get('attending');
  if (!name || (attending !== 'yes' && attending !== 'no')) return json({ ok: false }, 400);
  const yes = attending === 'yes';
  const family = FAMILIES.has(f.get('family')) ? f.get('family') : null;
  const guests = yes ? Math.min(Math.max(parseInt(f.get('guests'), 10) || 1, 1), 10) : 0;
  const comment = yes ? String(f.get('comment') || '').trim().slice(0, 500) : '';
  await env.DB.prepare('INSERT INTO rsvp (family, name, attending, guests, comment) VALUES (?, ?, ?, ?, ?)')
    .bind(family, name, yes ? 1 : 0, guests, comment || null).run();
  return json({ ok: true });
}

async function admin(request, env, scope, base, suffix) {
  const mine = scope === 'all' ? '1 = 1' : 'family = ?';
  const bind = scope === 'all' ? [] : [scope];
  if (suffix === '/delete') {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const id = parseInt((await request.formData()).get('id'), 10);
    if (id > 0) await env.DB.prepare(`DELETE FROM rsvp WHERE id = ? AND ${mine}`).bind(id, ...bind).run();
    return Response.redirect(new URL(base, request.url).href, 303);   // back to the list with GET, no resubmit
  }
  const { results } = await env.DB.prepare(`SELECT * FROM rsvp WHERE ${mine} ORDER BY id DESC`).bind(...bind).all();
  const headers = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  if (suffix === '.csv') {
    return new Response(toCsv(results, scope), { headers: { ...headers, 'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="ilham-asmar-${scope}.csv"` } });
  }
  return new Response(adminPage(results, scope, base), { headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
}

// rows arrive newest first; a guest who answered twice counts once, with their latest answer
function latestPerGuest(rows) {
  const seen = new Set();
  return rows.map((r) => ({ ...r, current: !seen.has(nameKey(r.name)) && !!seen.add(nameKey(r.name)) }));
}

function toCsv(rows, scope) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Tarix (UTC)', ...(scope === 'all' ? ['Ailə'] : []), 'Ad', 'Gələcək', 'Nəfər', 'Şərh', 'Aktual cavab'];
  const lines = [head.map(cell).join(';')];
  for (const r of latestPerGuest(rows)) {
    lines.push([r.created_at, ...(scope === 'all' ? [familyLabel(r.family)] : []), r.name, r.attending ? 'Bəli' : 'Xeyr',
      r.guests, r.comment, r.current ? 'Bəli' : 'Xeyr (daha yenisi var)'].map(cell).join(';'));
  }
  return '﻿' + lines.join('\r\n');   // BOM + ";" so Excel opens ə, ş, ğ correctly
}

function adminPage(rows, scope, base) {
  const all = latestPerGuest(rows);
  const cur = all.filter((r) => r.current);
  const yes = cur.filter((r) => r.attending);
  const people = (list) => list.reduce((n, r) => n + r.guests, 0);
  const both = scope === 'all';
  const split = both ? `<p class="sub">${['gadimbayli', 'asadov', null]
    .map((f) => `${familyLabel(f)}: <b>${people(yes.filter((r) => r.family === f))}</b> nəfər`).join(' · ')}</p>` : '';
  const tr = (r) => `<tr class="${r.current ? '' : 'old'}${r.attending ? ' yes' : ' no'}">
    <td><time datetime="${esc(r.created_at)}">${esc(r.created_at)}</time></td>
    ${both ? `<td>${esc(familyLabel(r.family))}</td>` : ''}
    <td>${esc(r.name)}${r.current ? '' : ' <small>(köhnə cavab)</small>'}</td>
    <td class="ans">${r.attending ? 'Gələcək' : 'Gələ bilməyəcək'}</td>
    <td>${r.attending ? r.guests : '—'}</td>
    <td class="cm">${esc(r.comment)}</td>
    <td><form method="post" action="${esc(base)}/delete" data-name="${esc(r.name)}"><input type="hidden" name="id" value="${r.id}"><button class="del">Sil</button></form></td></tr>`;
  return `<!doctype html><html lang="az"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Qonaqların cavabları · ${esc(FAMILY_NAME[scope])}</title>
<style>
  :root { --navy: #1f2f6e; --ink: #26324f; --muted: #66708c; --line: #dfe1ef; --bg: #f1f2f9; }
  * { box-sizing: border-box; margin: 0; }
  body { font: 16px/1.5 system-ui, sans-serif; background: var(--bg); color: var(--ink); padding: 20px 16px 40px; }
  h1 { font: 600 1.4rem Georgia, serif; color: var(--navy); margin-bottom: 4px; }
  .sub { color: var(--muted); font-size: .9rem; margin-bottom: 14px; }
  .sub b { color: var(--ink); }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 14px; }
  .stat { background: #fff; border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; }
  .stat b { display: block; font-size: 1.8rem; line-height: 1.1; color: var(--navy); }
  .stat span { color: var(--muted); font-size: .85rem; }
  .bar { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 10px; }
  a.btn { background: var(--navy); color: #fff; text-decoration: none; padding: 9px 16px; border-radius: 999px; font-size: .9rem; }
  .wrap { overflow-x: auto; background: #fff; border: 1px solid var(--line); border-radius: 10px; }
  table { border-collapse: collapse; width: 100%; min-width: 640px; font-size: .92rem; }
  th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { background: #f7f8fc; font-weight: 600; color: var(--muted); font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; }
  tr.yes .ans { color: #2f7a4b; font-weight: 600; }
  tr.no .ans { color: #a33a3a; font-weight: 600; }
  tr.old td { opacity: .45; }
  .cm { max-width: 320px; white-space: pre-wrap; }
  button.del { background: none; border: 1px solid #d9b3b3; color: #a33a3a; border-radius: 999px; padding: 4px 12px; font: inherit; font-size: .82rem; cursor: pointer; }
  button.del:hover { background: #a33a3a; color: #fff; }
  .empty { padding: 28px; text-align: center; color: var(--muted); }
</style></head><body>
<h1>Qonaqların cavabları · ${esc(FAMILY_NAME[scope])}</h1>
<p class="sub">İlham &amp; Əsmər · 27.01.2027 · yeni cavabları görmək üçün səhifəni yeniləyin</p>
<div class="stats">
  <div class="stat"><b>${people(yes)}</b><span>nəfər gələcək</span></div>
  <div class="stat"><b>${yes.length}</b><span>«bəli» cavabı</span></div>
  <div class="stat"><b>${cur.length - yes.length}</b><span>gələ bilməyəcək</span></div>
  <div class="stat"><b>${cur.length}</b><span>cəmi cavab</span></div>
</div>
${split}
<div class="bar"><span class="sub" style="margin:0">Qonaq bir neçə dəfə cavab veribsə, sonuncu cavab sayılır.</span><a class="btn" href="${esc(base)}.csv">CSV yüklə</a></div>
<div class="wrap">${all.length
    ? `<table><thead><tr><th>Nə vaxt</th>${both ? '<th>Ailə</th>' : ''}<th>Ad</th><th>Cavab</th><th>Nəfər</th><th>Şərh</th><th></th></tr></thead><tbody>${all.map(tr).join('')}</tbody></table>`
    : '<p class="empty">Hələ heç kim cavab verməyib.</p>'}</div>
<script>
  for (const f of document.querySelectorAll('form[data-name]')) {
    f.addEventListener('submit', (e) => { if (!confirm('«' + f.dataset.name + '» cavabı silinsin? Bunu geri qaytarmaq olmaz.')) e.preventDefault(); });
  }
  // in the viewer's own timezone; month names spelled out because some phones print 'az' months as "M12"
  const M = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avq', 'sen', 'okt', 'noy', 'dek'];
  for (const t of document.querySelectorAll('time')) {
    const d = new Date(t.dateTime);
    t.textContent = d.getDate() + ' ' + M[d.getMonth()] + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
</script>
</body></html>`;
}
