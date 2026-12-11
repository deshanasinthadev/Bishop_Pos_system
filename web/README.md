# Bishop Technologies — website

The public face of Bishop Technologies: a mobile-first, bilingual (English /
සිංහල) marketing site with a **live job tracker**, a **POS-synced hardware
store** with WhatsApp checkout, and a **partner control panel**.

Lives in `web/` next to the existing Electron POS. It is a separate app with its
own dependencies so the desktop build is untouched.

```bash
cd web
npm install
npm run dev        # http://localhost:5174
```

Runs in **demo mode** until Supabase keys exist: every page works against seeded
data in the browser, and `/admin` accepts
`partner@bishoptechnologies.lk` / `bishop2026`. See
[docs/DEPLOY.md](docs/DEPLOY.md) for going live.

## What is inside

| Route | Purpose |
| --- | --- |
| `/` | Hero with quick-track, 3 pillars, live workshop pulse, process, featured picks, recent builds |
| `/repair` | PC & laptop repair: fault list, typical prices, 5-step process, WhatsApp booking form pre-filled with device + fault, FAQ, track lookup | Repair tab |
| `/track` | Receipt lookup (`BT-1042` / `SW-205`), milestone timeline, technician notes, live queue |
| `/store` | Live stock, instant search, category + price pills, one-tap WhatsApp orders |
| `/software` | Services, portfolio, 5-step workflow, stacks, WhatsApp CTA |
| `/contact` | Channels, hours, map link |
| `/admin` | Partner sign-in, repairs + projects + store CRUD, live-strip stats |
| `/privacy`, `/terms` | Bilingual policy pages |

## Design system

Colours are lifted straight from the Bishop Technologies emblem and defined as
Tailwind v4 tokens in `src/index.css`:

| Token | Value | Use |
| --- | --- | --- |
| `ink` | `#13221F` | headings, primary buttons, active nav |
| `ink-soft` | `#1E2926` | dark surfaces |
| `emerald-deep` | `#1B5E4B` | links, tech accents |
| `emerald-bright` | `#10B981` | circuit lines, live dots, progress |
| `mint` | `#E7F6EF` | success chips, WhatsApp secondary buttons |
| `paper` / `mist` | `#FFFFFF` / `#F4F6F6` | surfaces |

Motifs: a low-opacity circuit-trace texture (`.circuit`, `.circuit-light`)
drawn from the logo, and an isometric-laptop mark in `public/brand/`.

Motion is intentional and short: a 440 ms page transition, 700 ms scroll
reveals, 300 ms control transitions, all with `cubic-bezier(.22,1,.36,1)`.
`prefers-reduced-motion` disables everything.

## Homepage order

1. Hero headline + the **service picker** — "What do you need today?" with four tiles (PC repair, buy hardware, website, POS/software). Selecting a tile swaps the contextual primary CTA; the `services[]` array in `pages/home.tsx` is the single source of truth for tiles, icons and destinations.
2. Four-service overview strip linking to each destination page.
3. Live workshop pulse and queue preview.
4. Featured store picks, why-Bishop, process, WhatsApp banner.

## Mobile first

- Sticky top bar + a **thumb-zone bottom tab bar** (Home · Repair · Track · Store · Menu) on phones.
- 44 px+ tap targets, `env(safe-area-inset-bottom)` padding, no horizontal
  overflow at 320–430 px.
- Store filters collapse into a bottom sheet; carousels use native scroll snap.
- Verified at 390 px and 1280 px with zero horizontal scroll on every route.

## Structure

```
web/
├── src/
│   ├── lib/           i18n (+ full Sinhala dictionary), api (Supabase + demo), types, format helpers, store
│   ├── components/    brand, layout (header/footer/reveal), job, store-card, track-search, bottom-nav
│   └── pages/         home, track, store, software, contact, admin, legal
├── supabase/migrations/0001_bishop_web.sql   schema, RLS, masked RPCs, POS sync notes
├── docs/DEPLOY.md     Supabase + Cloudflare Pages setup
├── scripts/ssr-check.tsx                     render smoke test for every page
└── public/            _headers, _redirects, brand mark
```

## Checks

```bash
npm run typecheck
npm run build

```

The render smoke test renders all nine pages in Node (no browser needed):

```bash
npx esbuild scripts/ssr-check.tsx --bundle --platform=node --format=cjs \
  --outfile=/tmp/ssr.cjs --loader:.css=empty --jsx=automatic \
  --define:import.meta.env='{"VITE_SUPABASE_URL":"","VITE_SUPABASE_ANON_KEY":""}' \
  && node /tmp/ssr.cjs
```
