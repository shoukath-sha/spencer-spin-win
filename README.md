# Spencer Mobiles – Spin & Win Contest Landing Page

A standalone promotional Spin & Win web campaign built for **Spencer Mobiles** (`https://spencermobile.com/IN/`) using pure **HTML5**, **CSS3**, and **Vanilla JavaScript** with zero frameworks or build steps.

## Project Structure

```text
.
├── index.html
├── style.css
├── script.js
├── admin.html
├── admin.css
├── admin.js
├── assets/
│   ├── logo.png
│   ├── logo-white.png
│   └── prizes/
│       ├── airpods.png
│       ├── headset.png
│       ├── phone-case.png
│       ├── screen-guard.png
│       └── voucher.png
└── README.md
```

## Key Features

- **Pure Web Stack:** Zero build dependencies, zero frameworks, runs directly in any modern browser.
- **7-Segment Interactive SVG Wheel:** Features AirPods, Wired Headset, Phone Case, Screen Guard, Purchase Voucher, and two Better Luck Next Time segments with custom vector icons and smooth `requestAnimationFrame` deceleration.
- **Strict One-Spin-Per-User Lock:** Each visitor can spin once (`localStorage` + persistent cookie lock). Re-entering or refreshing the site keeps the spin button disabled and blocks additional spins.
- **Deterministic 10-Spin Prize Distribution:** Every 10th completed spin (`spinNumber % 10 === 0`) awards **Phone Case**, while spins `1–9`, `11–19`, `21–29`, etc. result in **Better Luck Next Time**, persisted via `localStorage`.
- **Hidden Spin & Gift Report (`/admin.html`):** Unlinked internal analytics page (not exposed anywhere in the customer UI) showing total spins, gift counts, next guaranteed win milestone, spin-by-spin timestamps, filters, and CSV export.
- **Accessible Result Modal:** Built with the native `<dialog>` element (`showModal()`, light-dismiss support, keyboard `Esc` handling, and confetti celebration on wins).
- **Responsive Design:** Two-column desktop layout and vertically stacked mobile layout without horizontal overflow.

## Running Locally (Shared JSON Database)

Run the included zero-dependency Node.js server to enable shared persistent storage (`data/spins.json`) across all visitors, tabs, and the hidden `/admin.html` report:

```bash
node server.mjs
```

Then open `http://127.0.0.1:4173/` (customer wheel) or `http://127.0.0.1:4173/admin.html` (internal spin & gift report with database reset). If deployed as static files without the Node server, the app automatically falls back to `localStorage`, cookies, and `IndexedDB`.

## Deploying to Vercel

This project is ready for direct static deployment on Vercel with no build step:

### Option 1: Vercel CLI

1. Install the Vercel CLI if needed:
   ```bash
   npm install -g vercel
   ```
2. From the project root directory (where `index.html` resides), run:
   ```bash
   vercel --prod
   ```
3. Accept the default static settings (Framework Preset: **Other**, Build Command: *empty*, Output Directory: `.`).

### Option 2: Vercel Dashboard (Git or Drag & Drop)

1. Push this repository to GitHub, GitLab, or Bitbucket.
2. Open **Add New Project** in the Vercel dashboard and import the repository.
3. Leave **Framework Preset** as `Other`, **Build Command** blank, and **Output Directory** as `.`.
4. Click **Deploy**.
