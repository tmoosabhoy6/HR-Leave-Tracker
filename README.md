# HR Leave Tracker

A leave desk for HR staff. Staff send requests from a phone-friendly form (English or Arabic). The admin sees each request with an eligibility check against that person's allowance and history, then approves or declines it.

- **Leave form:** `/apply` (public). Staff choose their name, leave type and dates, and get a 6-character reference to check the status later.
- **Admin:** `/`. Requests, People, Calendar and Settings. There is no login, so anyone with the link can use it. Share it only with the people who approve leave.
- **Request desk:** `/desk`. For the Musaid who takes requests in person. Like the admin, it has no login.

## The desk workflow

1. **New request** at the desk: the person, department, ID or position, leave type and dates, an optional reason, the replacement and their position, and the replacement dates. Saving opens the slip and the print dialog.
2. The printed slip matches the paper *Monthly Leave & Replacement Form*, with everything filled in except the three signatures (employee, replacement, supervisor).
3. Once all three have signed, the desk presses **Signed, send to HR**. Only then does the request appear in the admin's Requests. Until then the desk can edit, reprint or delete it, and it can take a request back from HR before HR decides.
4. HR approves it, or marks it **Not approved** with a reason. The reason is required and is shown at the desk and on the public status check. The desk can WhatsApp or copy a message to the person with the decision.
5. Approved leave stays **open** until the person is back. The desk (or HR) then presses **Back from leave** and enters the day they actually left and the day they came back. From then on the request is **Closed**, and the actual dates are what count against their allowance.

## Rules

- Pay in **IQD** means **Iraqi** rules. Any other currency means **foreign** rules. Override per person under *Edit details*.
- Each group has its own allowances in **Settings**: days off per month, annual leave days per year and an optional sick-leave limit.
- Annual leave is either all available from 1 January or earned 1/12 per month.
- Fridays can be excluded from day counts.
- The leave year is the calendar year.

## Stack

A Cloudflare Worker (`src/worker.js`) with a D1 database (`hr-leave-tracker`). The pages in `public/` are plain ES modules with Preact and htm (vendored, so there's no frontend build). `scripts/build-assets.mjs` bundles `public/` into the Worker at deploy time. The leave rules live in `public/js/logic.js` and are shared by the server and the admin app.

## Deploying

Every push to `main` deploys automatically through GitHub Actions (`.github/workflows/deploy.yml`). The workflow applies any new database migrations, then deploys the Worker. You can also run it by hand from the Actions tab.

It needs one repository secret, `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with **Workers Scripts: Edit** and **D1: Edit** permissions on this account.

## Commands

```bash
npm install
```

```bash
npx wrangler d1 migrations apply hr-leave-tracker --local
```

```bash
npm run dev
```

```bash
npm run deploy
```

To reload the staff list from a payroll sheet, generate the seed file. It is git-ignored because it holds staff names and IDs. Applying it **deletes all requests**, so use it only for a fresh start:

```bash
python3 scripts/seed_from_xlsx.py path/to/payroll.xlsx
```

```bash
npx wrangler d1 execute hr-leave-tracker --remote --file seed/seed.sql
```

To add individual people, use *People → Add person* in the app instead.
