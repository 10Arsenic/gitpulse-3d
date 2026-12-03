// GitPulse 3D — data layer.
// Resolution order (first one that works wins):
//   1. fresh localStorage cache
//   2. static snapshot  data/<user>.json   (written daily by the GitHub Action)
//   3. GitHub GraphQL   (only when the visitor supplied a token)
//   4. GitHub REST profile + public contributions proxy (full year, no token)
//   5. GitHub REST public events (~90 days)
//   6. Showcase Demo    (procedural, never fails)

const CACHE_PREFIX = 'gitpulse:v2:';
const CACHE_TTL = 30 * 60 * 1000;
const DAY_MS = 86400000;
const TOTAL_DAYS_MAX = 53 * 7;

export const LANG_COLORS = {
  JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', Java: '#b07219',
  'C++': '#f34b7d', C: '#555555', 'C#': '#178600', Go: '#00ADD8', Rust: '#dea584',
  Ruby: '#701516', PHP: '#4F5D95', Swift: '#F05138', Kotlin: '#A97BFF', Dart: '#00B4AB',
  HTML: '#e34c26', CSS: '#563d7c', SCSS: '#c6538c', Shell: '#89e051', Vue: '#41b883',
  Svelte: '#ff3e00', Lua: '#000080', GLSL: '#5686a5', 'Jupyter Notebook': '#DA5B0B',
  Solidity: '#AA6746', Zig: '#ec915c', Elixir: '#6e4a7e', Haskell: '#5e5086',
  Scala: '#c22d40', R: '#198CE7', 'Objective-C': '#438eff', Astro: '#ff5a03',
};

const iso = (d) => d.toISOString().slice(0, 10);
const parseDay = (s) => new Date(s + 'T00:00:00Z');

function todayUTC() {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
}

/* ---------------------------------------------------------------- cache */

function cacheGet(login) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + login.toLowerCase());
    if (!raw) return null;
    const { at, model } = JSON.parse(raw);
    return { model, fresh: Date.now() - at < CACHE_TTL };
  } catch {
    return null;
  }
}

function cacheSet(login, model) {
  try {
    localStorage.setItem(CACHE_PREFIX + login.toLowerCase(), JSON.stringify({ at: Date.now(), model }));
  } catch { /* storage full or blocked — the app works without it */ }
}

/* ---------------------------------------------------------------- fetch helpers */

async function getJSON(url, headers = {}, timeout = 9000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { headers, signal: ctl.signal });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function gh(path, token) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return getJSON('https://api.github.com' + path, headers);
}

const GQL_QUERY = `query($login:String!){user(login:$login){login name avatarUrl url
followers{totalCount}
repositories(first:100,ownerAffiliations:OWNER,isFork:false,orderBy:{field:STARGAZERS,direction:DESC}){totalCount nodes{name description url stargazerCount diskUsage pushedAt primaryLanguage{name color}}}
contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}`;

async function gql(login, token) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: GQL_QUERY, variables: { login } }),
      signal: ctl.signal,
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const json = await res.json();
    if (!json.data?.user) {
      const err = new Error('User not found');
      err.status = 404;
      throw err;
    }
    return json.data.user;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------------------------------------------------------- normalisers */

// Accepts raw GitHub events or the trimmed form the snapshot Action stores.
function detailsFromEvents(events = []) {
  const details = {};
  for (const e of events) {
    const date = (e.created_at || '').slice(0, 10);
    const repo = (typeof e.repo === 'string' ? e.repo : e.repo?.name || '').split('/').pop();
    if (!date || !repo) continue;
    let n = 0;
    if (e.type === 'PushEvent') n = e.size ?? e.payload?.size ?? 1;
    else if (['PullRequestEvent', 'IssuesEvent', 'CreateEvent', 'PullRequestReviewEvent'].includes(e.type)) n = 1;
    if (!n) continue;
    (details[date] ||= {});
    details[date][repo] = (details[date][repo] || 0) + n;
  }
  return details;
}

function emptyYear() {
  const end = todayUTC();
  const start = new Date(end.getTime() - (52 * 7 + end.getUTCDay()) * DAY_MS);
  const days = [];
  for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) days.push({ date: iso(new Date(t)), count: 0 });
  return days;
}

function daysFromDetails(details) {
  const days = emptyYear();
  for (const d of days) {
    const r = details[d.date];
    if (r) d.count = Object.values(r).reduce((a, b) => a + b, 0);
  }
  return days;
}

function repoFromRest(r) {
  return {
    name: r.name, description: r.description || '', url: r.html_url, stars: r.stargazers_count || 0,
    size: r.size || 0, pushedAt: r.pushed_at, language: r.language || null,
    color: LANG_COLORS[r.language] || null,
  };
}

function repoFromGql(r) {
  return {
    name: r.name, description: r.description || '', url: r.url, stars: r.stargazerCount || 0,
    size: r.diskUsage || 0, pushedAt: r.pushedAt, language: r.primaryLanguage?.name || null,
    color: r.primaryLanguage?.color || LANG_COLORS[r.primaryLanguage?.name] || null,
  };
}

function modelFromGql(u, events, source) {
  const days = u.contributionsCollection.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount }));
  return finalize({
    user: {
      login: u.login, name: u.name || u.login, avatar: u.avatarUrl, url: u.url,
      followers: u.followers?.totalCount ?? 0, publicRepos: u.repositories?.totalCount ?? 0,
    },
    days,
    repos: (u.repositories?.nodes || []).map(repoFromGql),
    details: detailsFromEvents(events),
    source,
  });
}

/* ---------------------------------------------------------------- finalize */

function finalize({ user, days, repos, details = {}, source, note = '' }) {
  const today = iso(todayUTC());
  days = days
    .filter((d) => d.date <= today)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(-TOTAL_DAYS_MAX);
  // Trim so the first column starts on a Sunday when we had to slice mid-week.
  while (days.length > 7 && days.length > TOTAL_DAYS_MAX - 7 && parseDay(days[0].date).getUTCDay() !== 0) days.shift();

  let run = 0, longest = 0, total = 0, best = { date: days[0]?.date, count: 0 }, activeDays = 0;
  for (const d of days) {
    total += d.count;
    run = d.count > 0 ? run + 1 : 0;
    d.streak = run;
    if (run > longest) longest = run;
    if (d.count > best.count) best = { date: d.date, count: d.count };
    if (d.count > 0) activeDays++;
  }
  // Current streak: today may still be empty without breaking it.
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  const current = i >= 0 ? days[i].streak : 0;

  const ranked = [...repos].sort((a, b) => b.stars - a.stars || b.size - a.size);
  const weights = {};
  for (const r of repos) {
    if (!r.language) continue;
    weights[r.language] = (weights[r.language] || 0) + Math.max(1, Math.sqrt(r.size || 1));
  }
  const wsum = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  const languages = Object.entries(weights)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, w]) => ({
      name, share: w / wsum,
      color: repos.find((r) => r.language === name)?.color || LANG_COLORS[name] || '#8b9bb4',
    }));

  return {
    user, days, details, languages, source, note,
    repos: ranked.slice(0, 6),
    stats: { total, current, longest, best, activeDays, stars: repos.reduce((a, r) => a + r.stars, 0) },
    generatedAt: Date.now(),
  };
}

/* ---------------------------------------------------------------- demo */

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function demoProfile(login = 'neon-coder', note = '') {
  let seed = 7;
  for (const ch of login) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
  const rnd = mulberry32(seed);
  const repoDefs = [
    ['nebula-engine', 'Rust', 2140, 48000, 'Realtime GPU particle engine'],
    ['pulse-ui', 'TypeScript', 1312, 22000, 'Motion-first component system'],
    ['synthwave.sh', 'Shell', 640, 3100, 'Terminal theme + dotfiles'],
    ['quantum-notes', 'Python', 455, 15500, 'Notebook-driven ML experiments'],
    ['shader-lab', 'GLSL', 388, 8200, 'A playground of fragment shaders'],
    ['orbit-api', 'Go', 201, 12800, 'Edge-native API gateway'],
  ];
  const repos = repoDefs.map(([name, language, stars, size, description]) => ({
    name, language, stars, size, description, url: 'https://github.com/' + login + '/' + name,
    pushedAt: new Date().toISOString(), color: LANG_COLORS[language],
  }));
  const days = emptyYear();
  const details = {};
  const n = days.length;
  const streakStart = n - 47;
  let burst = 0;
  days.forEach((d, i) => {
    const dow = parseDay(d.date).getUTCDay();
    const season = 0.55 + 0.45 * Math.sin((i / n) * Math.PI * 3.2 + 1.1);
    if (rnd() < 0.045) burst = 3 + Math.floor(rnd() * 6);
    let c = 0;
    const active = i >= streakStart || rnd() < (dow === 0 || dow === 6 ? 0.38 : 0.78) * (0.5 + season * 0.6);
    if (active) {
      c = 1 + Math.floor(Math.pow(rnd(), 2.2) * 11 * season);
      if (burst > 0) { c += 6 + Math.floor(rnd() * 14); burst--; }
      if (i >= streakStart) c += Math.floor(rnd() * 5);
    }
    if (i === n - 12) c = 41;
    d.count = c;
    if (c > 0) {
      const a = repos[Math.floor(Math.pow(rnd(), 1.6) * repos.length)].name;
      details[d.date] = { [a]: c };
      if (c > 6) {
        const b = repos[Math.floor(rnd() * repos.length)].name;
        if (b !== a) { const part = Math.floor(c / 3); details[d.date] = { [a]: c - part, [b]: part }; }
      }
    }
  });
  return finalize({
    user: { login, name: login === 'neon-coder' ? 'Neon Coder' : login, avatar: '', url: 'https://github.com/' + login, followers: 1284, publicRepos: 42 },
    days, repos, details, source: 'demo', note,
  });
}

/* ---------------------------------------------------------------- main entry */

export async function loadProfile(login, { token = '', onStatus = () => {}, force = false } = {}) {
  login = (login || '').trim().replace(/^@/, '');
  if (!login || !/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(login)) return demoProfile('neon-coder', login ? 'That does not look like a GitHub username — showing the demo.' : '');

  const cached = cacheGet(login);
  if (!force && cached?.fresh) return cached.model;

  const remember = (model) => { cacheSet(login, model); return model; };

  // 2. Static snapshot written by the GitHub Action.
  if (!token) {
    try {
      onStatus('Checking for a snapshot…');
      const snap = await getJSON(`data/${login.toLowerCase()}.json`, {}, 5000);
      if (snap?.user?.contributionsCollection) return remember(modelFromGql(snap.user, snap.events, 'snapshot'));
    } catch { /* no snapshot for this user — carry on */ }
  }

  try {
    // 3. Token → GraphQL: the exact calendar GitHub shows on the profile.
    if (token) {
      onStatus('Querying GitHub GraphQL…');
      const [u, events] = await Promise.all([
        gql(login, token),
        gh(`/users/${login}/events/public?per_page=100`, token).catch(() => []),
      ]);
      return remember(modelFromGql(u, events, 'graphql'));
    }

    // 4/5. Tokenless REST.
    onStatus('Fetching GitHub profile…');
    const [u, repoList, events] = await Promise.all([
      gh(`/users/${login}`),
      gh(`/users/${login}/repos?per_page=100&sort=pushed`),
      gh(`/users/${login}/events/public?per_page=100`).catch(() => []),
    ]);
    const user = { login: u.login, name: u.name || u.login, avatar: u.avatar_url, url: u.html_url, followers: u.followers, publicRepos: u.public_repos };
    const repos = repoList.filter((r) => !r.fork).map(repoFromRest);
    const details = detailsFromEvents(events);

    let days, source = 'proxy';
    try {
      onStatus('Loading contribution calendar…');
      const cal = await getJSON(`https://github-contributions-api.jogruber.de/v4/${encodeURIComponent(u.login)}?y=last`, {}, 7000);
      days = cal.contributions.map((c) => ({ date: c.date, count: c.count }));
      if (!days.length) throw new Error('empty calendar');
    } catch {
      source = 'events';
      days = daysFromDetails(details);
    }
    return remember(finalize({ user, days, repos, details, source }));
  } catch (err) {
    if (cached) return { ...cached.model, note: 'GitHub is unreachable — showing your last cached world.' };
    const note = err.status === 404 ? `No GitHub user named “${login}” — showing the demo world.`
      : err.status === 401 ? 'That token was rejected — showing the demo world.'
      : err.status === 403 || err.status === 429 ? 'GitHub rate limit reached — showing the demo world. Add a token for live data.'
      : 'Could not reach GitHub — showing the demo world.';
    return demoProfile(login, note);
  }
}
