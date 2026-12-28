# Launcher

Single entry page for the three **SOHOFI BRICO** apps: products, sales and finance. One price
tag per app, a live online / offline light, quick links straight to the till or the expense list,
and a help sheet for starting and troubleshooting everything.

Vanilla JS for the page, React + `framer-motion` only for the animated logo on the startup screen.

![Vite](https://img.shields.io/badge/Vite-6.4-646cff)
![React](https://img.shields.io/badge/React-18.3-149eca)

> Part of a monorepo. See the [root README](../README.md) for the suite overview.

![Launcher home — all three apps online](docs/screenshots/home.png)

| Startup screen | Mobile |
| --- | --- |
| ![Startup screen with the animated logo](docs/screenshots/startup.png) | ![Home on a phone](docs/screenshots/home-mobile.png) |

---

## Features

- **Startup screen**: the animated SOHOFI BRICO logo (same animation as the apps' loaders, from
  [`ibrahimsohofi/animate_logo`](https://github.com/ibrahimsohofi/animate_logo)) on a paper plate
  over the navy pegboard, with a *Chargement… / جارٍ التحميل…* caption
  - shown while the first status check pings the three apps
  - at least 1.8 s so the animation is seen, never longer than 5 s
  - a click or any key press skips it; reduced-motion users keep the fades only
- **One tag per app** — products (:5173), sales (:5174), finance (:5175); each tag shows the app's
  folio number, icon, description, features, folder and barcode
- **Live status** — every 8 s (and when the tab becomes visible again) the page pings each app.
  *En ligne* / *Vérification…* / *Hors ligne*, with the exact command to start an app that is down
- **Quick links** — under the sales tag (*Nouvelle vente*, *Vente QR*) and the finance tag
  (*Dépenses*, *Rapports*); they appear only once the app answers
- **Help sheet** (`?` or `F1`) — keyboard shortcuts, the apps and their ports, how to start
  everything, the "check now" button, the address to open from a phone / tablet on the shop network
- **FR / ع toggle** — Arabic switches the whole page to RTL; the choice is remembered per device
- **Keyboard** — `1`, `2`, `3` (top row or numpad) open products, sales and finance

---

## Getting started

```bash
bun install
bun run dev          # http://localhost:5170
bun run dev:solo     # same page, does NOT start the three apps
```

`bun run dev` also starts the three apps (`bun run dev` in each folder, page + API, after
`bun install` in any package with missing dependencies). They stop with the launcher. An app whose
page port already answers is left alone. Opt out with `LAUNCHER_START_APPS=0` (`dev:solo`).

| URL | Description |
| --- | --- |
| http://localhost:5170 | Launcher |

---

## URLs and configuration

Each tag points at the hostname the launcher was opened with plus that app's port, so it also
works from another device on the shop network (`http://192.168.1.20:5170` opens
`http://192.168.1.20:5174` for sales). Hosted previews that carry the port in the subdomain
(`5170-abc.preview.host`) are handled too.

Override any URL in `launcher/.env`:

| Variable | Default |
| --- | --- |
| `VITE_PRODUCTS_URL` | `<protocol>//<host>:5173` |
| `VITE_SALES_URL` | `<protocol>//<host>:5174` |
| `VITE_FINANCE_URL` | `<protocol>//<host>:5175` |

Ports are declared in [`src/apps.js`](./src/apps.js) (page port + API port shown in the help sheet,
folder name, quick links). The API port is informational: each app's `bun run dev` starts its own API.

---

## Scripts

| Script | Description |
| --- | --- |
| `bun run dev` | Vite dev server on :5170, starts the three apps |
| `bun run dev:solo` | Vite dev server on :5170, apps not started |
| `bun run build` | Production build into `dist/` |
| `bun run preview` | Serve the production build on :5170 |
| `bun run lint` | Biome lint (JS + JSX) |
| `bun run format` | Biome formatter |

---

## Project structure

```
launcher/
├── index.html               Page shell (top bar, board, tag list, help dialog, #boot host)
├── public/
│   ├── sohofibrico_icon.webp  Brand mark
│   └── same-preview.js        Same preview helper
├── src/
│   ├── main.js              Boot, texts, status checks, keyboard, clock, startup screen timing
│   ├── splash.jsx           Startup screen (React + framer-motion, mounted into #boot)
│   ├── components/AnimatedLogo.tsx   Logo animation (same source as the apps)
│   ├── apps.js              The three apps: ports, folders, URLs, quick links
│   ├── i18n.js              FR / AR messages (bootLoading, status, help, ...)
│   ├── help.js              Help sheet: shortcuts, app list, commands, LAN address
│   ├── icons.js             Inline SVG icons
│   └── style.css            Pegboard theme (navy #07294D, orange #F76B03), startup screen, animations
├── vite.config.js           Port 5170 + plugin that starts the three apps in dev
└── biome.json               Lints src/**/*.js and src/**/*.jsx
```

### Startup screen markup

`index.html` contains an empty `<div id="boot" class="boot-host"></div>`. `main.js` mounts
`splash.jsx` into it on load and dismisses it when the first status check finishes (respecting the
1.8 s / 5 s window and the skip on click / key). The last screen is removed from the DOM after its
fade-out, so the page underneath is untouched.

---

## Notes

- No database: the launcher only pings the apps' pages. *En ligne* means the page answers, not that
  its database is ready.
- `react`, `react-dom` and `framer-motion` are dependencies only for the startup screen. After
  pulling on a machine that already had `node_modules`, run `bun install` in this folder.
- The page is `noindex, nofollow`: it is a desk tool, not a public site.
