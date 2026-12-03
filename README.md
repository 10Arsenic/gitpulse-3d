# GitPulse 3D

Your GitHub year, rendered as a living neon metropolis.

Every day of the last year is a glass tower: its height is that day's contributions, its lit windows show how busy the day was, and its tint follows the language of the repo you worked in. Light beams mark your peak days, and your top repositories orbit the skyline as holographic monoliths.

- **Zero build.** Plain HTML, Tailwind via CDN and Three.js ES modules via `importmap`. Host it on GitHub Pages as-is.
- **Deep link.** `?user=USERNAME` loads straight into that profile's world.
- **Story Mode.** A 9:16 frame with a streak badge and auto-orbiting camera. Export a 1080×1920 PNG or an 8-second clip.
- **Never blank.** Snapshot → live API → cache → Showcase Demo, in that order.

## Deploy in 3 minutes

1. Create a public repo named `gitpulse-3d` and push these files to `main`.
2. **Settings → Pages →** Source: *Deploy from a branch*, Branch: `main` / root.
3. **Settings → Actions → General → Workflow permissions:** *Read and write permissions*.
4. **Actions → Snapshot GitHub data → Run workflow.** This writes `data/<you>.json`, and then refreshes it daily.

Your world is now live at `https://10arsenic.github.io/gitpulse-3d/`. On GitHub Pages the repo owner is the default profile, so the link works even without `?user=`.

## Add it to your GitHub profile README

1. Open your live site, then **⋯ → Save banner PNG (for README)**. It downloads `preview.png`.
2. Put that file in this repo at `assets/preview.png` and push.
3. Paste this into your profile README (the `10Arsenic/10Arsenic` repo):

```markdown
<a href="https://10arsenic.github.io/gitpulse-3d/?user=10Arsenic">
  <img src="https://10arsenic.github.io/gitpulse-3d/assets/preview.png" alt="Enter my GitHub year in 3D" width="100%">
</a>

<p align="center"><b><a href="https://10arsenic.github.io/gitpulse-3d/?user=10Arsenic">▶ Enter my 3D coding world</a></b></p>
```

For an animated banner, record a clip in Story Mode, convert it to a GIF, save it as `assets/preview.gif` and point the `src` at that instead.

## URL parameters

| Parameter | Effect |
|---|---|
| `?user=USERNAME` | Load that GitHub profile |
| `?story=1` | Open directly in 9:16 Story Mode |
| `?demo` | Force the Showcase Demo world |

Keyboard: `S` toggles Story Mode, `R` replays the intro, `Esc` leaves Story Mode.

## Where the data comes from

| Order | Source | Coverage | Needs |
|---|---|---|---|
| 1 | `localStorage` cache (30 min) | whatever was last loaded | nothing |
| 2 | `data/<user>.json` snapshot from the Action | full year, exact | the workflow in this repo |
| 3 | GitHub GraphQL | full year, exact | a token entered under **⋯ → GitHub token** |
| 4 | GitHub REST + [github-contributions-api](https://github.com/grubersjoe/github-contributions-api) | full year | nothing (third-party service) |
| 5 | GitHub REST public events | about 90 days | nothing |
| 6 | Showcase Demo | procedural | nothing |

Notes:

- A token is stored only in the visitor's browser and is sent only to `api.github.com`. A token with no scopes is enough for public data.
- To include private contributions in the snapshot, add a repo secret `GITPULSE_TOKEN` (classic PAT with `read:user`).
- To snapshot a different account, set a repo variable `GITPULSE_USER`.
- Per-day repo names in the hover card come from GitHub's public events feed, which only reaches back about 90 days. Older days show the count alone.

## Files

| # | File | Purpose |
|---|---|---|
| 1 | `index.html` | Page shell, importmap, HUD markup |
| 2 | `css/styles.css` | Glass UI, Story frame, loader |
| 3 | `js/data.js` | Fetching, caching, fallbacks, demo generator |
| 4 | `js/world.js` | Three.js scene, shaders, bloom, picking, camera |
| 5 | `js/main.js` | URL params, HUD, hover card, Story Mode, exports |
| 6 | `.github/workflows/snapshot.yml` | Daily data snapshot |
| 7 | `README.md` | This file |

## Run locally

ES modules need an HTTP server, so opening `index.html` from disk will not work.

```bash
npx serve .
```

## Performance

Towers are a single instanced draw call with a procedural shader, and the floor reflection is a mirrored copy instead of a second render pass. On touch devices bloom runs at half resolution, and the renderer lowers its pixel ratio automatically if the frame rate drops below about 44 fps.
