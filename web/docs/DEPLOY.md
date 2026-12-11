# Deploying the Bishop Technologies website

The site is a static React app. Cloudflare Pages hosts the files, Supabase
provides the database and the partner logins. Both have a free tier that
covers everything described here.

## 1. Supabase (free tier)

1. Create a project at [supabase.com](https://supabase.com) (region: Mumbai
   `ap-south-1` is the lowest latency from Sri Lanka).
2. Open **SQL Editor** and run the whole of
   `supabase/migrations/0001_bishop_web.sql`.
3. **Authentication → Providers → Email**: turn email sign-in on and disable
   "Allow new users to sign up" (the partners are created by hand).
4. **Authentication → Users → Add user** for each partner. Copy the user UUID.
5. Promote each user to partner (run in the SQL editor, one row per person):

   ```sql
   insert into public.partner_accounts (user_id, display_name, role)
   values ('PASTE-USER-UUID', 'Partner One', 'partner');
   ```

   Use `'owner'` for the one account that should be able to add other
   partners.
6. **Project Settings → API**: copy the Project URL and the `anon` /
   publishable key. These are the only two values the website needs.
7. **Database → Replication**: make sure `jobs` is in the `supabase_realtime`
   publication (the migration adds it) so the tracking page updates without a
   refresh.

### Why this is safe for customers

| Visitor type | Can do |
| --- | --- |
| Anonymous visitor | Read published products and projects. Look up a job **only** by typing its exact receipt number, through a rate-limited function. |
| Partner (signed in) | Create and edit repairs, projects and stock from `/admin`. |
| Shop POS (service_role key, server side only) | Write rows directly; RLS is bypassed by that key. |

Anonymous users have no `SELECT` grant on `jobs`. Names are shortened to
`First L.` and phone numbers are dropped by `masked_job_json()` before the row
ever leaves the database. `track_job()` allows 20 lookups per client per
10 minutes.

## 2. Cloudflare Pages (free tier)

1. Push this repository to GitHub.
2. Cloudflare → **Workers & Pages → Create → Pages → Connect to Git**.
3. Settings:

   | Setting | Value |
   | --- | --- |
   | Framework preset | Vite |
   | Root directory | `web` |
   | Build command | `npm run build` |
   | Build output directory | `dist` |

4. **Environment variables** (Production *and* Preview):

   ```
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key>
   ```

5. Deploy. `public/_redirects` and `public/_headers` are copied into `dist`,
   so deep links (`/track`, `/admin`) work and assets are cached for a year.

Add the final Pages URL to **Supabase → Authentication → URL Configuration**
as the Site URL, and to the redirect allow-list.

## 3. Local development

```bash
cd web
cp .env.example .env    # fill in the two Supabase values
npm install
npm run dev             # http://localhost:5174
```

Without a `.env` the site runs in **demo mode**: every page works against
seeded data held in the browser, and `/admin` accepts
`partner@bishoptechnologies.lk` / `bishop2026`. That is only for reviewing the
design — connect Supabase before showing it to customers.

## 4. Pushing from the shop POS

The POS only needs to write to three tables. Example upsert from a Node script
using the service-role key (keep it on the shop machine, never in the site):

```js
import { createClient } from '@supabase/supabase-js'
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

await db.from('jobs').upsert({
  ref: 'BT-1042',
  kind: 'repair',
  title: 'Dell Inspiron 15 — no power',
  title_si: 'Dell Inspiron 15 — බලය නැත',
  customer_name: 'Nimal Perera',
  device: 'Dell Inspiron 15 3511',
  status: 'in_progress',
  milestones: [
    { title: 'Device received', title_si: 'උපාංගය ලැබුණි', done: true, at: new Date().toISOString() },
    { title: 'Diagnosis complete', title_si: 'රෝග විනිශ්චය අවසන්', done: false, at: null }
  ],
  notes: [{ body: 'DC jack failed', body_si: 'DC jack අසාර්ථක', at: new Date().toISOString() }]
}, { onConflict: 'ref' })

await db.from('products').upsert({
  sku: 'RAM-KF16-32',
  name: 'Kingston Fury Beast 16GB DDR4',
  price: 12500,
  stock: 8,
  published: true
}, { onConflict: 'sku' })
```

`jobs.updated_at` and `completed_at` are maintained by a trigger, so marking
a job `done` is all the POS needs to do — the site turns green by itself.

## 5. Before going live

- [ ] Replace the phone number, email and address in `src/lib/i18n.ts` (`site`).
- [ ] Replace `demoJobs` / `demoProducts` seed values or clear them.
- [ ] Upload real product photos and set `image_url`, or keep the generated
      monogram tiles (they are designed to look intentional).
- [ ] Set the WhatsApp number in `site.whatsapp` (digits only, country code,
      no `+`) — every order button is built from it.
- [ ] Test one real receipt lookup end to end in incognito mode.
