const C = CONFIG;
const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const start = new Date(C.date);
const [y, mo, dd] = new Intl.DateTimeFormat('en-CA', { timeZone: C.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  .format(start).split('-').map(Number);
const dow = new Date(Date.UTC(y, mo - 1, dd)).getUTCDay();
const dateDots = `${pad(dd)} · ${pad(mo)} · ${y}`;

// ponytail: month/weekday names hardcoded per language, many browsers ship Intl without 'az'
const ruPlural = new Intl.PluralRules('ru');
const RU_FORM = { one: 0, few: 1, many: 2, other: 2 };
const RU_UNITS = { d: ['день', 'дня', 'дней'], h: ['час', 'часа', 'часов'], m: ['минута', 'минуты', 'минут'], s: ['секунда', 'секунды', 'секунд'] };
const EN_UNITS = { d: 'day', h: 'hour', m: 'minute', s: 'second' };
const L = {
  az: {
    weekdays: ['bazar', 'bazar ertəsi', 'çərşənbə axşamı', 'çərşənbə', 'cümə axşamı', 'cümə', 'şənbə'],
    wd: ['B.e', 'Ç.a', 'Ç', 'C.a', 'C', 'Ş', 'B'],
    month: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'],
    get monthNom() { return this.month; },
    long: (w, d, m, yr) => `${w[0].toLocaleUpperCase('az') + w.slice(1)}, ${d} ${m} ${yr}`,
    unit: (k) => ({ d: 'gün', h: 'saat', m: 'dəqiqə', s: 'saniyə' })[k],   // Azerbaijani nouns don't change after numbers
  },
  ru: {
    weekdays: ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'],
    wd: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
    month: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
    monthNom: ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'],
    long: (w, d, m, yr) => `${w[0].toUpperCase() + w.slice(1)}, ${d} ${m} ${yr}`,
    unit: (k, v) => RU_UNITS[k][RU_FORM[ruPlural.select(+v)]],
  },
  en: {
    weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    wd: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
    month: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    get monthNom() { return this.month; },
    long: (w, d, m, yr) => `${w}, ${d} ${m} ${yr}`,
    unit: (k, v) => EN_UNITS[k] + (+v === 1 ? '' : 's'),
  },
};

// ---- RSVP (hoisted refs: apply() fills the form's texts) ----
const form = $('#rsvpForm');
const STORE = 'rsvp-ilham-asmar';
const remembered = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } };

let lang = 'az';
let T = C.text.az;
let timer;

// ---- Fill the invitation in the chosen language (textContent only, never innerHTML with user data) ----
function apply(chosen) {
  lang = chosen;
  T = C.text[lang];
  const l = L[lang];
  const [groom, bride] = C.names[lang];
  document.documentElement.lang = lang;
  document.title = T.pageTitle;
  const params = new URLSearchParams(location.search);
  const vals = {
    ...T, groom, bride,
    initials: `${groom[0]}&${bride[0]}`,
    mono1: groom[0], mono2: bride[0],
    families: (C.families[params.get('from')] || C.families.both)[lang],
    dateDots,
    dateLong: l.long(l.weekdays[dow], dd, l.month[mo - 1], y),
    monthYear: `${l.monthNom[mo - 1]} ${y}`,
  };
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = vals[el.dataset.t] ?? ''; });
  $('#map').title = T.mapTitle;
  $('#open').ariaLabel = T.sealHint;
  form.elements.comment.placeholder = T.rsvpCommentPh;
  form.elements.family.value = C.families[params.get('from')] && params.get('from') !== 'both' ? params.get('from') : '';
  if (remembered()) showDone(remembered());

  // personal link: ?to=Name replaces "Qonağımız"; Russian drops "Дорогой", which would need the guest's gender
  const to = params.get('to');
  if (to) {
    $('#guest').textContent = to.slice(0, 60);
    if (!form.elements.name.value) form.elements.name.value = to.slice(0, 80);   // the guest's name, ready in the RSVP form
    if (lang === 'ru') $('#dear').remove();
  }

  // Venue
  T.events.forEach((ev) => {
    const box = document.createElement('div');
    box.className = 'event';
    for (const [cls, val] of [['e-title', ev.title], ['e-time', ev.time], ['e-place', ev.place], ['e-addr', ev.address]]) {
      if (!val) continue;
      const el = document.createElement('p');
      el.className = cls;
      el.textContent = val;
      box.append(el);
    }
    $('#events').append(box);
  });
  $('#map').src = `https://maps.google.com/maps?q=${encodeURIComponent(C.mapQuery)}&z=15&hl=${lang}&output=embed`;
  $('#directions').href = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(C.mapQuery)}`;

  // Calendar (month of the wedding, Monday first)
  const firstDow = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const cells = l.wd.map((d) => `<span class="wd">${d}</span>`);
  for (let i = 0; i < firstDow; i++) cells.push('<span></span>');
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(d === dd
      ? `<span class="the-day">${d}<svg viewBox="0 0 60 60" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M44 9C33 2 12 6 7 24c-4 16 8 30 25 29 17-1 25-14 22-29-2-9-10-14-20-14"/></svg></span>`
      : `<span>${d}</span>`);
  }
  $('#cal').innerHTML = cells.join('');

  tick();
  timer = setInterval(tick, 1000);
}

// ---- Step 1: language screen ----
const langScreen = $('#langScreen');
document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
  if (langScreen.classList.contains('gone')) return;
  apply(b.dataset.lang);
  langScreen.classList.add('gone');
  setTimeout(() => langScreen.remove(), 900);
}));

// ---- Step 2, opening: tapping the seal breaks it and swings the card's doors open onto the ballroom ----
const gate = $('#gate');
const audio = $('#audio');
const musicBtn = $('#music');
let revealed = false;
function reveal() {
  if (revealed) return;
  revealed = true;
  window.scrollTo(0, 0);
  document.body.classList.add('revealing', 'revealed');
  gate.classList.add('gone');
  setTimeout(() => { gate.remove(); document.body.classList.remove('locked'); }, 1400);
}
function openInvite() {
  if (gate.classList.contains('open')) return;
  gate.classList.add('open');
  if (C.music) {   // the tap is the user gesture browsers require for audio
    audio.src = C.musicStart ? `${C.music}#t=${C.musicStart}` : C.music;   // media fragment: browser seeks before playing
    audio.volume = 0.7;
    musicBtn.hidden = false;
    audio.play().catch(() => {});
  }
  setTimeout(reveal, rm ? 0 : 1100);   // the names start writing in while the doors are still swinging
}
$('#open').addEventListener('click', openInvite);
musicBtn.addEventListener('click', () => (audio.paused ? audio.play() : audio.pause()));
audio.addEventListener('play', () => { musicBtn.classList.add('playing'); musicBtn.ariaLabel = T.musicOff; });
audio.addEventListener('pause', () => { musicBtn.classList.remove('playing'); musicBtn.ariaLabel = T.musicOn; });

// ---- Falling white swan feathers, with a crystal glint every third ----
// ponytail: 18 CSS-animated imgs; canvas only if you want hundreds
const GLINT = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 0c.6 7 5 11.4 12 12-7 .6-11.4 5-12 12-.6-7-5-11.4-12-12 7-.6 11.4-5 12-12Z" fill="#fff"/></svg>');
const fall = $('.feathers');
for (let i = 0; i < 18; i++) {
  const p = document.createElement('img');
  const glint = i % 3 === 2;
  p.src = glint ? GLINT : `assets/feather-${1 + (i % 6)}.webp`;
  if (glint) p.className = 'glint';
  p.alt = '';
  const size = glint ? 8 + Math.random() * 10 : 18 + Math.random() * 16;
  Object.assign(p.style, {
    left: `${Math.random() * 100}%`,
    width: `${size}px`,
    animationDuration: `${12 + Math.random() * 10}s` + (glint ? `, ${1.6 + Math.random() * 1.4}s` : ''),   // glints: fall, twinkle
    animationDelay: `${-Math.random() * 20}s`,
  });
  p.style.setProperty('--x', `${(Math.random() - 0.5) * 220}px`);
  fall.append(p);
}

// ---- Countdown ----
function set(id, v) {
  const el = $(id);
  el.nextElementSibling.textContent = L[lang].unit(id[1], v);
  if (el.textContent === String(v)) return;
  el.textContent = v;
  if (!rm) el.animate([{ transform: 'translateY(-55%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: 600, easing: 'cubic-bezier(.16,1,.3,1)' });
}
function tick() {
  const ms = start - Date.now();
  if (ms <= 0) {
    const p = document.createElement('p');
    p.className = 'verse';
    p.style.margin = '0 auto';
    p.textContent = T.married;
    $('#timer').replaceWith(p);
    return clearInterval(timer);
  }
  set('#d', Math.floor(ms / 864e5));
  set('#h', pad(Math.floor(ms / 36e5) % 24));
  set('#m', pad(Math.floor(ms / 6e4) % 60));
  set('#s', pad(Math.floor(ms / 1e3) % 60));
}

// ---- RSVP ----
const ifYes = $('.if-yes');
const msg = $('.rsvp-msg');
const done = $('.rsvp-done');
const nudge = $('#rsvpNudge');

function showDone(r) {
  $('.rsvp-thanks').textContent = (r.attending === 'yes' ? T.rsvpThanksYes : T.rsvpThanksNo).replace('{name}', r.name);
  form.hidden = true;
  done.hidden = false;
  updateNudge();
}

form.addEventListener('change', (e) => {
  if (e.target.name === 'attending') ifYes.hidden = e.target.value !== 'yes';
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = new FormData(form);
  const name = String(data.get('name') || '').trim();
  if (!name) { msg.textContent = T.rsvpErrName; form.elements.name.focus(); return; }
  if (!data.get('attending')) { msg.textContent = T.rsvpErrChoice; return; }
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  btn.textContent = T.rsvpSending;
  msg.textContent = '';
  try {
    const res = await fetch(C.rsvpUrl, { method: 'POST', body: new URLSearchParams(data) });
    if (!res.ok) throw new Error(res.status);
    const r = { name, attending: data.get('attending') };
    try { localStorage.setItem(STORE, JSON.stringify(r)); } catch {}
    showDone(r);
  } catch {
    msg.textContent = T.rsvpErrNet;
  } finally {
    btn.disabled = false;
    btn.textContent = T.rsvpSend;
  }
});

$('#rsvpEdit').addEventListener('click', () => {
  done.hidden = true;
  form.hidden = false;
  form.elements.name.focus();
});

// Floating reminder: after the hero, hidden while the form is on screen or once answered
let rsvpInView = false;
function updateNudge() {
  nudge.hidden = !!remembered() || rsvpInView || !document.body.classList.contains('revealed') || scrollY < innerHeight * 0.6;
}
new IntersectionObserver(([e]) => { rsvpInView = e.isIntersecting; updateNudge(); }).observe($('#rsvp'));
addEventListener('scroll', updateNudge, { passive: true });
