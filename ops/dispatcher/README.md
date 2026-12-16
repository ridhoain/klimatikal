# Workflow dispatcher (Cloudflare Worker)

GitHub's scheduler drops most runs of the frequent jobs (on 14 Dec 2026 the aurora and tropical
feeds went 17.7 hours between runs, which opened issue 65). This Worker calls `workflow_dispatch`
for `aurora`, `satellite-global`, `uptime` (every 15 min) and `tropical` (every 30 min). The
workflows keep their own `schedule:` as a backup.

## Deploy (once)

1. Create a fine-grained GitHub token for `ridhoain/klimatikal` with **Actions: Read and write** only.
   Set an expiry and note it down.
2. From this folder:

       npx wrangler secret put GITHUB_TOKEN
       npx wrangler deploy

3. Check: Cloudflare dashboard > Workers > klimatikal-dispatcher > Logs, and the Actions tab should show
   `workflow_dispatch` runs every 15 minutes.

Failures are logged and the Worker run is marked failed, so they show in the Worker's metrics.
