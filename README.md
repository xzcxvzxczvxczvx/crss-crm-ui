# crss-crm-ui

A **local-only** CRM frontend whose appearance is a 1:1 re-implementation of [Twenty CRM](https://twenty.com)'s
look — rebuilt from measured design tokens (see `DESIGN_TOKENS.md`), **not** copied from Twenty's
AGPL code. React + Vite + headless `ra-core` (react-admin core, MIT) with a backend-agnostic
DataProvider.

> No deploy, no publishing, no pushing, no signups. Reads a **local read-only** copy of the CRM data
> only — never touches live Neon.

## Architecture

- `server/index.mjs` — tiny **read-only** HTTP API over a local SQLite copy of the CRM leads data
  (`data/crm.db`, snapshot of `../crm/crm.db`). GET-only; react-admin simple-rest shape
  (`?sort&range&filter` + `Content-Range`). Uses Node's built-in `node:sqlite` opened `readOnly`.
- `src/dataProvider.js` — backend-agnostic ra-core DataProvider. First provider targets the local API
  via the Vite `/api` proxy. Writes are intentionally rejected (read-only). Swap this object to retarget.
- `src/styles/theme.css` — the measured Twenty tokens as `--t-*` CSS variables (light + dark).
- `src/pages/LeadsList.jsx` — Leads record index table (view bar + filter/sort chips + sortable table).
- `src/pages/LeadShow.jsx` — Lead record show page + 500px side panel, Twenty-style.

## Run (foreground, memory-capped)

```sh
npm install
# one shot (API + Vite together):
NODE_OPTIONS=--max-old-space-size=2048 npm run dev
```

- Web: http://localhost:5273  (Vite proxies `/api` → the read-only API on :8787)
- API alone: `npm run api`  ·  Web alone: `npm run dev:vite`

The laptop has limited RAM and no GPU — `NODE_OPTIONS=--max-old-space-size=2048` caps node heap.

## Data source

Local SQLite `data/crm.db` (copy of `t/calls/crm/crm.db`). Override with `CRM_DB=/path npm run api`.
Secrets (if ever needed) are referenced by vault key name only — none are stored here.

Twenty reference commit measured: `c7cd7b78f7852574bea4ca7ff3b29dd0bb1713a5`.
