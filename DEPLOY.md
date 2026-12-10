# Putting Atelier online

Two ways: **Oracle Cloud Always Free** (a free server that keeps your data; a bit more setup, below)
or **Render** (easiest; free preview wipes data, paid keeps it; further down).

## Oracle Cloud Always Free (free, keeps data)

### 1. Account
Sign up at oracle.com/cloud/free. Pick your **home region** carefully: free storage only works there
and it can't be changed. Frankfurt, London or Johannesburg are closest to Nigeria.

### 2. Server
Console → **Compute → Instances → Create instance**:
- **Image:** Canonical Ubuntu 24.04
- **Shape:** Ampere → `VM.Standard.A1.Flex`, 2 OCPUs and 12 GB memory (all Always Free).
  If it says "Out of host capacity", try again later or another availability domain; the fallback
  `VM.Standard.E2.1.Micro` (AMD, 1 GB) also works for a start.
- **SSH keys:** "Generate a key pair for me" → **download the private key** (you need it to log in).
- Create, wait for **Running**, copy the **Public IP address**.

### 3. Open the web ports
Instance page → the **subnet** link → **Security Lists** → the default list → **Add Ingress Rules**:
source `0.0.0.0/0`, TCP, destination port `80`; add another for `443`.

### 4. Install Atelier (one command)
On your Mac: `chmod 400 ~/Downloads/ssh-key-*.key` then
`ssh -i ~/Downloads/ssh-key-*.key ubuntu@YOUR_IP`. On the server paste:

```
curl -fsSL https://raw.githubusercontent.com/Atelierbuild/atelier-tests/main/scripts/oracle-setup.sh | sudo bash
```

It takes a few minutes, then prints the address (`http://YOUR_IP`). Open it and sign up.
Give yourself the top plan: `sudo atelier-plan you@example.com plus`

### 5. Your domain with HTTPS
Add a DNS **A record**: name `atelier`, value `YOUR_IP` (Cloudflare: "DNS only", grey cloud). Then run the
same command again with the domain on the end:
`curl -fsSL https://raw.githubusercontent.com/Atelierbuild/atelier-tests/main/scripts/oracle-setup.sh | sudo bash -s -- atelier.diurnallogic.com`

### Day to day on Oracle
- **Update** after pushing to GitHub: `sudo atelier-update`
- **Keys** (Gemini, YouTube): `sudo nano /etc/atelier.env`, then `sudo systemctl restart atelier`
- **Logs:** `sudo journalctl -u atelier -f`
- **Backups:** written daily to `/var/lib/atelier/backups` (last 7 kept). Copy one off the server now and then:
  `scp -i KEY ubuntu@YOUR_IP:/var/lib/atelier/backups/*.db .`
- Oracle may reclaim Always Free servers that sit almost completely idle for a week. Upgrading the
  account to "Pay As You Go" stops that and still costs nothing while you stay within the free limits.

---

# Render

Atelier runs as one Node server with a persistent disk. The database (SQLite) and everyone's
uploads live on that disk at `/data`. `render.yaml` describes the whole setup.

## Free preview first (current setup)

`render.yaml` is set to Render's **free** plan so you can put Atelier online at no cost and show it to people.
Know what free means before sharing the link:

- **Data doesn't stay.** The free plan has no disk, so accounts, projects and uploads are wiped whenever
  the server restarts or redeploys (every push to `main`, and whenever Render restarts free servers).
  Don't invite real users to sign up on the preview.
- **It sleeps** after about 15 minutes without visitors; the next visit takes up to a minute to wake it.
- **It's filled with the demo content** every time it starts (`SEED_DEMO=1`), so it never looks empty.
  Anyone can sign in with `demo@atelier.app` / `atelier123` to look around.

Steps:

1. In Render: **New +** → **Blueprint** → choose the repository → **Apply**.
2. Optional: in the service's **Environment** tab add a **new** `GEMINI_API_KEY` (make a fresh one; the
   old one appeared in screenshots) and `YOUTUBE_API_KEY`.
3. Open the `xxxx.onrender.com` address Render shows.

## Going live (paid, keeps data)

When you're ready for real users, edit `render.yaml`:

1. `plan: free` → `plan: starter` (about $7/month),
2. uncomment the `disk:` block (10 GB, about $2.50/month) and the `DATA_DIR` lines,
3. delete the `SEED_DEMO` lines and change `startCommand` to `npm start`,

then push. The demo content and demo account don't come across: the live site starts empty.
In the service's **Shell** tab, give your own account the top plan: `npm run plan -- you@example.com plus`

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

## Calls on mobile data (call relay)

Voice and video calls connect browsers directly. On mobile data and some office networks they can't
reach each other, so install the relay once on the Oracle server:

    sudo bash /opt/atelier/scripts/oracle-turn.sh atelier.atlcandela.name.ng

Then add three ingress rules to the subnet's security list in Oracle Cloud (source 0.0.0.0/0):
UDP 3478, TCP 3478, and UDP 49160-49200.
