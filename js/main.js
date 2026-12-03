// GitPulse 3D — UI wiring: URL params, HUD, hover card, Story Mode, exports.
import { World } from './world.js';
import { loadProfile, demoProfile } from './data.js';

const $ = (id) => document.getElementById(id);
const TOKEN_KEY = 'gitpulse:token';
const SOURCE_LABEL = { snapshot: 'live', graphql: 'live', proxy: 'live', events: '90 days', demo: 'demo' };
const FONT = '"Space Grotesk", system-ui, sans-serif';

const params = new URLSearchParams(location.search);
let model = null;
let avatarImg = null;
let recording = false;

const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };

/* ---------------------------------------------------------------- boot */

let world;
try {
  world = new World($('stage'), { onHover: showCard, onOpen: (repo) => window.open(repo.url, '_blank', 'noopener') });
} catch (err) {
  console.error(err);
  $('loader-text').textContent = 'WebGL is not available in this browser.';
  throw err;
}

function defaultUser() {
  if (params.has('demo')) return '';
  const q = params.get('user');
  if (q) return q;
  // On GitHub Pages (<owner>.github.io) the owner is the default world.
  const m = location.hostname.match(/^([a-z\d-]+)\.github\.io$/i);
  return m ? m[1] : '';
}

load(defaultUser());

async function load(login, { force = false } = {}) {
  const loader = $('loader');
  loader.classList.remove('done');
  $('loader-text').textContent = login ? `Building @${login}'s city…` : 'Loading showcase world…';
  try {
    model = login
      ? await loadProfile(login, { token: getToken(), force, onStatus: (s) => ($('loader-text').textContent = s) })
      : demoProfile();
  } catch (err) {
    console.error(err);
    model = demoProfile(login || undefined, 'Something went wrong — showing the demo world.');
  }
  await document.fonts?.ready;
  renderHud();
  world.setData(model);
  loader.classList.add('done');
  if (params.get('story') === '1' && !document.body.classList.contains('story')) setStory(true);
}

/* ---------------------------------------------------------------- HUD */

function fallbackAvatar(login) {
  const hue = [...login].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${hue},90%,60%)'/><stop offset='1' stop-color='hsl(${(hue + 110) % 360},90%,55%)'/></linearGradient></defs><rect width='80' height='80' fill='url(#g)'/><text x='40' y='53' font-family='sans-serif' font-size='36' font-weight='700' text-anchor='middle' fill='#03040a'>${login[0].toUpperCase()}</text></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

function countUp(el, to, ms = 1400) {
  const t0 = performance.now();
  const tick = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))).toLocaleString();
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function renderHud() {
  const { user, stats, languages, source, note } = model;
  const src = user.avatar || fallbackAvatar(user.login);
  $('avatar').src = src;
  $('story-avatar').src = src;
  avatarImg = new Image();
  avatarImg.crossOrigin = 'anonymous';
  avatarImg.src = src;

  $('user-name').textContent = user.name && user.name !== user.login ? `${user.name} · @${user.login}` : '@' + user.login;
  $('user-name').href = user.url;
  $('story-name').textContent = '@' + user.login;
  $('source-badge').textContent = SOURCE_LABEL[source] || source;
  $('source-badge').dataset.source = source;
  $('search-input').value = source === 'demo' && !params.get('user') ? '' : user.login;
  document.title = `@${user.login} — GitPulse 3D`;

  countUp($('st-total'), stats.total);
  countUp($('st-current'), stats.current);
  countUp($('st-longest'), stats.longest);
  countUp($('st-best'), stats.best.count);
  countUp($('story-streak'), stats.current);
  countUp($('story-total'), stats.total);
  $('story-lang').textContent = languages[0] ? `mostly ${languages[0].name}` : '';

  const bar = $('lang-bar'), legend = $('lang-legend');
  bar.replaceChildren();
  legend.replaceChildren();
  for (const l of languages) {
    const seg = document.createElement('i');
    seg.style.cssText = `width:${(l.share * 100).toFixed(1)}%;background:${l.color};box-shadow:0 0 10px ${l.color}`;
    bar.appendChild(seg);
    const item = document.createElement('span');
    const dot = document.createElement('i');
    dot.style.cssText = `display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:5px;background:${l.color}`;
    item.append(dot, `${l.name} ${Math.round(l.share * 100)}%`);
    legend.appendChild(item);
  }

  const noteEl = $('note');
  const text = note || (source === 'events' ? 'Showing public activity from the last ~90 days. Add a token for the full year.' : '');
  noteEl.textContent = text;
  noteEl.classList.toggle('hidden', !text);
}

/* ---------------------------------------------------------------- hover card */

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function showCard(hit, x, y) {
  const card = $('card');
  if (!hit) { card.classList.remove('show'); return; }
  card.replaceChildren();
  if (hit.type === 'day') {
    const { day, details } = hit;
    const date = new Date(day.date + 'T00:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    card.append(el('div', 'card-date', date));
    card.append(el('div', 'card-big', day.count ? day.count.toLocaleString() : 'Rest day'));
    card.append(el('div', 'card-sub', day.count ? (day.count === 1 ? 'contribution' : 'contributions') : 'No contributions'));
    if (details) {
      const wrap = el('div', 'mt-2');
      for (const [repo, n] of Object.entries(details).sort((a, b) => b[1] - a[1]).slice(0, 3)) {
        const row = el('div', 'card-row');
        row.append(el('span', '', repo), el('span', 'font-mono text-cyan-200', '×' + n));
        wrap.append(row);
      }
      card.append(wrap);
    }
    if (day.streak > 1) card.append(el('div', 'card-tag', `Day ${day.streak} of a streak`));
  } else {
    const r = hit.repo;
    card.append(el('div', 'card-date', 'Repository'));
    card.append(el('div', 'card-big !text-xl break-words', r.name));
    if (r.description) card.append(el('div', 'card-sub mt-1', r.description.slice(0, 110)));
    const wrap = el('div', 'mt-2');
    const rows = [['Stars', '★ ' + r.stars.toLocaleString()], ['Language', r.language || '—'], ['Size', r.size > 1024 ? (r.size / 1024).toFixed(1) + ' MB' : r.size + ' KB']];
    for (const [k, v] of rows) {
      const row = el('div', 'card-row');
      row.append(el('span', 'text-slate-400', k), el('span', '', v));
      wrap.append(row);
    }
    card.append(wrap, el('div', 'card-tag', 'Click to open on GitHub'));
  }
  const w = card.offsetWidth, h = card.offsetHeight;
  let left = x + 18, top = y + 18;
  if (left + w > innerWidth - 8) left = x - w - 18;
  if (top + h > innerHeight - 8) top = y - h - 18;
  card.style.left = Math.max(8, left) + 'px';
  card.style.top = Math.max(8, top) + 'px';
  card.classList.add('show');
}

/* ---------------------------------------------------------------- toast */

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ---------------------------------------------------------------- story mode + exports */

function setStory(on) {
  document.body.classList.toggle('story', on);
  world.setStory(on);
  if (on) {
    countUp($('story-streak'), model.stats.current, 1800);
    countUp($('story-total'), model.stats.total, 1800);
    if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) $('btn-rec').style.display = 'none';
  }
  syncUrl();
}

function syncUrl() {
  const p = new URLSearchParams();
  if (model && model.source !== 'demo') p.set('user', model.user.login);
  if (document.body.classList.contains('story')) p.set('story', '1');
  const qs = p.toString();
  history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawAvatar(ctx, x, y, size) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  if (avatarImg?.complete && avatarImg.naturalWidth) {
    ctx.save(); ctx.clip();
    ctx.drawImage(avatarImg, x, y, size, size);
    ctx.restore();
  } else {
    ctx.fillStyle = '#22d3ee'; ctx.fill();
  }
  ctx.lineWidth = size * 0.05;
  ctx.strokeStyle = 'rgba(103,232,249,0.8)';
  ctx.stroke();
  ctx.restore();
}

function neonGradient(ctx, x, w) {
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, '#67e8f9'); g.addColorStop(0.5, '#c4b5fd'); g.addColorStop(1, '#f9a8d4');
  return g;
}

// Draws the Story HUD onto a 2D canvas so PNG/video exports match what is on screen.
function drawStoryOverlay(ctx, w, h) {
  const s = w / 1080, pad = 64 * s;
  let g = ctx.createLinearGradient(0, h, 0, h * 0.58);
  g.addColorStop(0, 'rgba(3,4,10,0.88)'); g.addColorStop(1, 'rgba(3,4,10,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  g = ctx.createLinearGradient(0, 0, 0, h * 0.22);
  g.addColorStop(0, 'rgba(3,4,10,0.65)'); g.addColorStop(1, 'rgba(3,4,10,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  drawAvatar(ctx, pad, pad * 1.4, 110 * s);
  ctx.fillStyle = '#f1f5f9';
  ctx.font = `600 ${44 * s}px ${FONT}`;
  ctx.fillText('@' + model.user.login, pad + 136 * s, pad * 1.4 + 52 * s);
  ctx.fillStyle = 'rgba(103,232,249,0.85)';
  ctx.font = `600 ${24 * s}px "JetBrains Mono", monospace`;
  ctx.fillText('G I T P U L S E   3 D', pad + 136 * s, pad * 1.4 + 94 * s);

  const base = h - pad * 2.6;
  ctx.fillStyle = 'rgba(240,171,252,0.9)';
  ctx.fillText('C U R R E N T   S T R E A K', pad, base - 290 * s);
  ctx.font = `700 ${250 * s}px ${FONT}`;
  const num = String(model.stats.current);
  const nw = ctx.measureText(num).width;
  ctx.shadowColor = 'rgba(103,232,249,0.6)'; ctx.shadowBlur = 40 * s;
  ctx.fillStyle = neonGradient(ctx, pad, nw);
  ctx.fillText(num, pad, base - 60 * s);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#e2e8f0';
  ctx.font = `600 ${52 * s}px ${FONT}`;
  ctx.fillText('days', pad + nw + 20 * s, base - 60 * s);

  ctx.font = `500 ${34 * s}px ${FONT}`;
  let x = pad;
  const pills = [`${model.stats.total.toLocaleString()} contributions this year`];
  if (model.languages[0]) pills.push('mostly ' + model.languages[0].name);
  for (const text of pills) {
    const tw = ctx.measureText(text).width + 44 * s;
    roundRect(ctx, x, base, tw, 64 * s, 32 * s);
    ctx.fillStyle = 'rgba(10,14,32,0.65)'; ctx.fill();
    ctx.lineWidth = 2 * s; ctx.strokeStyle = 'rgba(160,200,255,0.28)'; ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(text, x + 22 * s, base + 44 * s);
    x += tw + 16 * s;
  }

  roundRect(ctx, 6 * s, 6 * s, w - 12 * s, h - 12 * s, 56 * s);
  ctx.lineWidth = 5 * s;
  ctx.shadowColor = 'rgba(34,211,238,0.9)'; ctx.shadowBlur = 30 * s;
  ctx.strokeStyle = neonGradient(ctx, 0, w);
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function drawBannerOverlay(ctx, w, h) {
  const s = w / 1600, pad = 56 * s;
  const g = ctx.createLinearGradient(0, h, 0, h * 0.5);
  g.addColorStop(0, 'rgba(3,4,10,0.85)'); g.addColorStop(1, 'rgba(3,4,10,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  drawAvatar(ctx, pad, h - pad - 120 * s, 120 * s);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#f1f5f9';
  ctx.font = `700 ${58 * s}px ${FONT}`;
  ctx.fillText('@' + model.user.login, pad + 150 * s, h - pad - 62 * s);
  ctx.fillStyle = 'rgba(103,232,249,0.9)';
  ctx.font = `500 ${30 * s}px ${FONT}`;
  ctx.fillText(`${model.stats.total.toLocaleString()} contributions  ·  ${model.stats.current}-day streak  ·  enter the 3D world →`, pad + 150 * s, h - pad - 14 * s);
  ctx.textAlign = 'right';
  ctx.font = `600 ${24 * s}px "JetBrains Mono", monospace`;
  ctx.fillText('G I T P U L S E   3 D', w - pad, pad + 20 * s);
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function savePng(w, h, overlay, name) {
  const canvas = world.snapshot(w, h);
  const ctx = canvas.getContext('2d');
  try {
    overlay(ctx, w, h);
    canvas.toBlob((blob) => { download(blob, name); toast('Saved ' + name); }, 'image/png');
  } catch (err) {
    console.error(err);
    toast('Could not export the image in this browser.');
  }
}

function recordClip() {
  if (recording) return;
  const mime = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) { toast('Video capture is not supported here — use screen recording.'); return; }
  const W = 720, H = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    world.onAfterRender = null;
    recording = false;
    $('btn-rec').classList.remove('recording');
    $('btn-rec').textContent = 'Record 8s clip';
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    download(new Blob(chunks, { type: mime }), `gitpulse-${model.user.login}-story.${ext}`);
    toast('Clip saved');
  };
  world.onAfterRender = (gl) => {
    ctx.drawImage(gl, 0, 0, W, H);
    drawStoryOverlay(ctx, W, H);
  };
  recording = true;
  $('btn-rec').classList.add('recording');
  rec.start();
  let left = 8;
  $('btn-rec').textContent = `● Recording ${left}s`;
  const timer = setInterval(() => {
    left--;
    if (left <= 0) { clearInterval(timer); rec.stop(); } else $('btn-rec').textContent = `● Recording ${left}s`;
  }, 1000);
}

/* ---------------------------------------------------------------- events */

$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('search-input').value.trim().replace(/^@/, '');
  if (!v) return;
  $('search-input').blur();
  params.set('user', v);
  load(v).then(syncUrl);
});

$('btn-story').addEventListener('click', () => setStory(true));
$('btn-exit').addEventListener('click', () => setStory(false));
$('btn-snap').addEventListener('click', () => savePng(1080, 1920, drawStoryOverlay, `gitpulse-${model.user.login}-story.png`));
$('btn-rec').addEventListener('click', recordClip);

const menu = $('menu');
$('btn-menu').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('hidden'); });
document.addEventListener('click', () => menu.classList.add('hidden'));

menu.addEventListener('click', async (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'share') {
    syncUrl();
    try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast(location.href); }
  } else if (act === 'banner') {
    savePng(1600, 800, drawBannerOverlay, 'preview.png');
  } else if (act === 'replay') {
    world.playIntro();
  } else if (act === 'refresh') {
    if (model.source === 'demo' && !params.get('user')) load('');
    else load(model.user.login, { force: true }).then(syncUrl);
  } else if (act === 'token') {
    $('token-input').value = getToken();
    $('token-dialog').showModal();
  } else if (act === 'demo') {
    params.delete('user');
    load('').then(syncUrl);
  }
});

$('token-dialog').addEventListener('close', () => {
  if ($('token-dialog').returnValue !== 'save') return;
  const v = $('token-input').value.trim();
  try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  toast(v ? 'Token saved in this browser' : 'Token removed');
  if (model.source !== 'demo' || params.get('user')) load(model.user.login, { force: true });
});
$('token-clear').addEventListener('click', () => {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  $('token-dialog').close('cancel');
  toast('Token removed');
});

addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea') || e.metaKey || e.ctrlKey) return;
  if (e.key === 's' || e.key === 'S') setStory(!document.body.classList.contains('story'));
  else if (e.key === 'Escape' && document.body.classList.contains('story')) setStory(false);
  else if (e.key === 'r' || e.key === 'R') world.playIntro();
});
