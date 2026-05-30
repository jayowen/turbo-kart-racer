# Deploying Turbo Kart Racer

Live: https://turbo-kart-racer.pages.dev
Repo: https://github.com/jayowen/turbo-kart-racer
Cloudflare account: Jay@businessbldrs.com (`2fd03c29d0dd0d4e2e15065a564c005b`)

## Option A — Native Cloudflare Pages + GitHub (push-to-deploy)

Connecting a repo to Pages is a one-time browser step (it authorizes the
Cloudflare GitHub App). A "Direct Upload" project can't be converted in place, so
the Git-connected project is created fresh. Using the **same name** keeps the
`turbo-kart-racer.pages.dev` URL.

1. Cloudflare dashboard → **Workers & Pages** → (delete the existing
   `turbo-kart-racer` project if present, so the name is free).
2. **Create application → Pages → Connect to Git** → authorize GitHub →
   pick `jayowen/turbo-kart-racer`.
3. Build settings:
   - **Framework preset:** None
   - **Build command:** `bash build.sh`
   - **Build output directory:** `dist`
   - **Production branch:** `main`
4. Save & Deploy. Every push to `main` now auto-builds; PRs get preview URLs.

(If you'd rather not delete the live project, connect under a new name and
re-point the custom domain later.)

## Option B — Manual deploy (current setup, no linkage)

```sh
export CLOUDFLARE_ACCOUNT_ID=2fd03c29d0dd0d4e2e15065a564c005b
bash build.sh
wrangler pages deploy dist --project-name turbo-kart-racer --branch main --commit-dirty=true
```

## Tests (run before deploying)

```sh
node test/smoke.js     # full headless race
node test/regress.js   # 43 assertions
```
