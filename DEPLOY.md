# Putting Atelier online (Render)

Atelier runs as one Node server with a persistent disk. The database (SQLite) and everyone's
uploads live on that disk at `/data`. `render.yaml` describes the whole setup.

## First deploy

1. Push this repository to GitHub (already done if you're reading this on `main`).
2. In Render: **New +** → **Blueprint** → choose the repository. Render reads `render.yaml` and creates:
   - a **Starter** web service (about $7/month) in **Frankfurt**,
   - a **10 GB disk** mounted at `/data` (about $2.50/month).
3. When it asks for secret values, paste your **new** Gemini key into `GEMINI_API_KEY`
   (make a fresh one; the old one appeared in screenshots) and your `YOUTUBE_API_KEY`.
   Both are optional: without them Storm gives general outlines and lessons link to YouTube search.
4. Click **Apply**. The first build takes a few minutes. When it's live, open the `.onrender.com`
   address Render shows and create your account.
5. Give your own account the top plan: in the service's **Shell** tab run
   `npm run plan -- you@example.com plus`

## Your domain (atelier.diurnallogic.com)

1. Render → the service → **Settings** → **Custom Domains** → add `atelier.diurnallogic.com`.
2. At your domain's DNS (Cloudflare or Porkbun) add a **CNAME** record:
   name `atelier`, target the `xxxx.onrender.com` address Render shows.
   On Cloudflare, set it to **DNS only** (grey cloud).
3. Render issues the HTTPS certificate on its own within a few minutes.

## Day to day

- **Deploys:** every push to `main` deploys automatically. A deploy restarts the server; the disk keeps all data.
- **Backups:** the server writes a copy of the database to `/data/backups` every day and keeps the last 7.
  Download one from the **Shell** tab if you ever need it. For extra safety, also copy them somewhere
  off Render now and then.
- **Plans:** billing isn't connected yet. Change someone's plan with
  `npm run plan -- their@email.com studio` (or `starter`, `plus`). Run it without a plan to see theirs.
- **Health:** Render checks `/api/health`; if the server stops answering, Render restarts it.
- **Demo data:** never created on the live site. (Set `SEED_DEMO=1` only for a throwaway preview.)

## Limits by plan

| Plan | Price | Active projects | People per project |
| --- | --- | --- | --- |
| Starter | free | 3 | 4 |
| Studio | $5/month | unlimited | 20 |
| Atelier+ | $10/month | unlimited | unlimited |

The project lead's plan decides the team size. Finished projects don't count towards the project limit.

## When you outgrow one server

One Starter server with SQLite comfortably serves thousands of daily users. Signs it's time to grow:
pages slowing down at busy times, or CPU in Render's metrics staying high. In order:

1. **Bigger instance** (Render → Settings → Instance type). No code changes.
2. **Uploads to object storage** (Cloudflare R2) so images are served from a CDN and the disk only holds the database.
3. **Postgres + several servers.** Needed for millions of users. The rate limiter (`server/security.js`)
   and sessions are written so they can move to shared storage (Redis/Postgres) at that point.
