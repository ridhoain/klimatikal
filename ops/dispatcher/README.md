# Workflow dispatcher (Cloudflare Worker)

GitHub's scheduler delays and drops runs (on 14 Dec 2026 the aurora and tropical feeds went 17.7
hours between runs, which opened issue 65; over the ten days to 27 Dec 2026 the twice-daily
forecast jobs started a median of 4 to 6 hours after their cron time, OLR about 9 hours). A
Cloudflare cron fires this Worker every 15 minutes and it calls `workflow_dispatch` for:

| Workflow | When (UTC) | Why then |
|---|---|---|
| `aurora`, `satellite-global`, `uptime` | every 15 min | frequent feeds and the monitor |
| `tropical` | every 30 min | JTWC and NHC |
| `pipeline` (IFS) | 00:45, 07:45, 12:45, 19:45 | open data lands about 00:27, 07:34, 12:27, 19:34 |
| `aifs` | 01:15, 08:15, 13:15, 20:15 | about 25 min after IFS |
| `ens` | 08:15, 20:15 | ENS lands about 07:40, 19:40 |
| `olr` | 08:30 | needs the IFS 00z run |
| `fire` | 05:30, 17:30 | GWIS updates once a day |
| `so2` | 10:45, 22:45 | CAMS by 10:00, 22:00 |
| `ibtracs` | 13:15 | daily at most |

Times sit on the 15-minute slots the cron fires on. The workflows keep their own `schedule:` as a
backup; every job finds its work already published when a late backup run arrives (the SO2 job
downloads the CAMS run again, which costs only time). If upstream timing changes, change the time
here and in the workflow's header comment. Tests: `tests/dispatcher.test.js`.

## Deploy (once)

1. Create a fine-grained GitHub token for `ridhoain/klimatikal` with **Actions: Read and write** only.
   Set an expiry and note it down.
2. From this folder:

       npx wrangler secret put GITHUB_TOKEN
       npx wrangler deploy

3. Check: Cloudflare dashboard > Workers > klimatikal-dispatcher > Logs, and the Actions tab should show
   `workflow_dispatch` runs every 15 minutes.

Failures are logged and the Worker run is marked failed, so they show in the Worker's metrics.
