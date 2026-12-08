# Spencer Mobiles – Spinning Wheel Contest (Supabase Edition)

Promotional Spin & Win contest website for **Spencer Mobiles** (`https://spencermobile.com/IN/`) powered by static **HTML5 / CSS3 / Vanilla JavaScript** and a **Supabase** backend (PostgreSQL + Edge Functions + Supabase Auth + RLS).

## Project Structure

```text
.
├── index.html                           # Customer landing page, registration form, SVG wheel & WhatsApp claim modal
├── style.css                            # Brand-aligned responsive stylesheet
├── script.js                            # Mobile validation, Edge Function spin flow, wheel animation & WhatsApp link
├── config.js                            # Central configuration (Supabase URL, anon key, WhatsApp number, Turnstile key)
├── admin.html                           # Authenticated administrator dashboard
├── admin.css                            # Admin dashboard stylesheet
├── admin.js                             # Supabase Auth login, live stats, claim management & CSV export
├── assets/
│   ├── logo.png
│   ├── logo-white.png
│   └── prizes/
│       ├── airpods.png
│       ├── headset.png
│       ├── phone-case.png
│       ├── screen-guard.png
│       └── voucher.png
└── supabase/
    ├── config.toml                      # Edge Function config (verify_jwt = false for public participant API)
    ├── migrations/
    │   ├── 001_init.sql                 # Tables, constraints, atomic RPC, rate limits & strict RLS policies
    │   └── 002_add_full_name.sql        # Additive migration adding participants.full_name & updating RPC
    └── functions/
        └── spin-wheel/
            └── index.ts                 # Edge Function for phone normalization, eligibility check & atomic spin
```

---

## 1. Supabase Setup Instructions (Free Plan)

### Step 1: Create a Supabase Project
1. Sign in at [supabase.com](https://supabase.com/) and create a new project (e.g., `spencer-spin-win`).
2. Note your **Project URL** (`https://<PROJECT_REF>.supabase.co`), **Publishable / Anon Key**, and **Project Ref** from **Project Settings → API**.

### Step 2: Run the SQL Schema & Migrations
1. Open **SQL Editor** in your Supabase Dashboard.
2. Paste and run [supabase/migrations/001_init.sql](file:///d:/3BP/sencersample/supabase/migrations/001_init.sql) (for a fresh project).
3. Paste and run [supabase/migrations/002_add_full_name.sql](file:///d:/3BP/sencersample/supabase/migrations/002_add_full_name.sql) to add `participants.full_name` and update `process_spin_attempt` without modifying existing records.
4. Verify in **Table Editor** that `participants` (including `full_name`), `spin_records`, `contest_settings`, `admin_users`, and `spin_rate_limits` exist and `contest_settings` has row `id = 1` (`contest_status = 'active'`).

### Step 3: Create an Administrator Account
1. Go to **Authentication → Users → Add user → Create new user** and create an admin email + password.
2. Copy the new user's **User UID**.
3. Run this SQL in **SQL Editor** (replacing `<ADMIN_USER_UUID>`):
   ```sql
   insert into public.admin_users (id, admin_role)
   values ('<ADMIN_USER_UUID>', 'super_admin');
   ```

### Step 4: Deploy the `spin-wheel` Edge Function
Using the Supabase CLI (`npx supabase@latest`):
```bash
npx supabase@latest login
npx supabase@latest link --project-ref vhpzchfuoticdkoznspx
npx supabase@latest functions deploy spin-wheel --no-verify-jwt
```
*(Recommended)* Pin your exact production origin(s) via Supabase Secrets (local development `http://localhost:5500`, `http://127.0.0.1:5500`, `https://shoukath-sha.github.io`, and `*.vercel.app` / `*.github.io` are already allowed by default):
```bash
npx supabase@latest secrets set ALLOWED_ORIGINS=https://your-production-domain.com
```
*(Optional)* To enable Cloudflare Turnstile CAPTCHA verification on spin submissions:
```bash
npx supabase@latest secrets set TURNSTILE_SECRET_KEY=<YOUR_TURNSTILE_SECRET_KEY>
```
And set `TURNSTILE_SITE_KEY` in `config.js`.

### Step 5: Configure `config.js`
Edit `config.js` with your Supabase project credentials:
```js
window.SPENCER_CONFIG = Object.freeze({
  SUPABASE_URL: 'https://<YOUR_PROJECT_REF>.supabase.co',
  SUPABASE_ANON_KEY: '<YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY>',
  EDGE_FUNCTION_NAME: 'spin-wheel',
  WHATSAPP_NUMBER: '918129804357',
  DEFAULT_COUNTRY_CODE: '+91',
  CONTEST_NAME: 'Spencer Mobiles Spinning Wheel Contest',
  TURNSTILE_SITE_KEY: '',
});
```
> **Security Note:** Never put `SUPABASE_SERVICE_ROLE_KEY` in `config.js` or any frontend file. Only the publishable/anon key belongs in `config.js`.

---

## 2. Deployment Instructions

Because the frontend is 100% static HTML, CSS, and JavaScript (no `server.mjs` or Node server required), it deploys directly to both **GitHub Pages** and **Vercel**.

### Option A: GitHub Pages
1. Commit and push your updated repository (including `config.js`) to GitHub (`main` branch).
2. Open your repository on GitHub → **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to `Deploy from a branch`.
4. Select branch `main` and folder `/ (root)`, then click **Save**.
5. Once published, open:
   - Contest page: `https://<username>.github.io/<repo>/`
   - Admin dashboard: `https://<username>.github.io/<repo>/admin.html`
6. In Supabase **Authentication → URL Configuration**, add your GitHub Pages URL under **Site URL** / **Redirect URLs**.

### Option B: Vercel
1. Push your repository to GitHub, GitLab, or Bitbucket.
2. In the [Vercel Dashboard](https://vercel.com/), click **Add New Project** and import the repository.
3. Keep:
   - **Framework Preset:** `Other`
   - **Build Command:** *(leave empty)*
   - **Output Directory:** `.`
4. Click **Deploy**.
5. Or deploy from CLI:
   ```bash
   npm i -g vercel
   vercel --prod
   ```
6. In Supabase **Authentication → URL Configuration**, add your Vercel domain (`https://<your-app>.vercel.app`).

---

## 3. Verification & Troubleshooting Checklist

### Functional & Security Verification
1. **New registration & spin:** Enter a valid 10-digit Indian mobile number (`+91`), accept Terms & Conditions, click **Register & Unlock Spin**, then click **SPIN**. Confirm rows appear in `participants` and `spin_records`.
2. **One spin per mobile number:** Attempt the same number again (including with spaces, `0` prefix, another browser, incognito mode, or cleared cookies/localStorage). Verify it returns `"You have already participated in this contest. Thank you for participating!"`.
3. **Concurrency & idempotency:** Send two simultaneous `POST /functions/v1/spin-wheel` requests with the same phone number (`Promise.all`)—only one succeeds (`200`), the second receives `409 ALREADY_PARTICIPATED`. Send two simultaneous requests with two new numbers—each receives a distinct sequential `spin_number`.
4. **RLS enforcement:** Attempt `GET /rest/v1/participants` or `POST /rest/v1/spin_records` using only the `anon` key without admin login—Supabase must deny access (`[]` or `401`/`403`).
5. **Admin dashboard (`admin.html`):** Sign in with your `admin_users` account, verify live counts, inventory, filters, status updates (`Pending` → `Screenshot Received` → `Verified` → `Delivered`), and CSV export. Sign in with a non-admin auth user and confirm access is rejected.
6. **WhatsApp claim:** On a winning spin (every 10th global spin awards **Phone Case**), click **CLAIM YOUR PRIZE ON WHATSAPP** and verify it opens `https://wa.me/918129804357?text=...` with the registered mobile number, spin number, and prize name, without uploading any screenshot to Supabase.

### Common Troubleshooting
- **"Supabase project is not configured in config.js yet":** Replace the placeholder `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `config.js`.
- **Edge Function returns 404 or CORS error:** Ensure `supabase functions deploy spin-wheel --no-verify-jwt` succeeded and `supabase/config.toml` has `verify_jwt = false`.
- **Admin login says "not authorized in admin_users":** Verify the user's UUID from **Authentication → Users** is inserted into `public.admin_users`.
