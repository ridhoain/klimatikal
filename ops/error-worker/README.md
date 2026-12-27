# Browser error reports (Cloudflare Worker + D1)

`web/errors.js`, loaded in the `<head>` of the weather map, posts uncaught errors, unhandled
promise rejections and the map's own caught start-up failure to `klimatikal.com/api/err`. This
Worker (route `klimatikal.com/api/err*`, so it runs before Cloudflare Pages) checks and stores
them in the D1 database `klimatikal-errors`, one row per day and fingerprint with a count. Added
27 December 2026 after the engineering assessment found no way to see failures on visitors'
devices.

What is kept and the abuse limits are listed at the top of `worker.js`; the privacy page
(`web/en/privacy/`, `web/id/privacy/`) says the same in plain words. Keep the three in step.

## Read the reports

    cd ops/error-worker
    npx wrangler d1 execute klimatikal-errors --remote --command \
      "SELECT day, count, kind, message, source, line, release FROM errors ORDER BY day DESC, count DESC LIMIT 50"

`release` is the `?v=` stamp of `map.js`, so a spike can be tied to a deploy.

## Deploy

    npx wrangler deploy                                              # the Worker
    npx wrangler d1 execute klimatikal-errors --remote --file schema.sql   # only for a new database

A daily cron (03:17 UTC) deletes rows older than 90 days. Tests: `tests/error-worker.test.js`.

## Alert

Every day the private repo `ridhoain/klimatikal-backups` runs `ops/error_alert.py` (workflow
`error-alert.yml`): any error fingerprint never seen before opens one issue there listing it
(message, file and line, count, map version, page path; no user-agent or country), and GitHub
emails the owner. Each fingerprint is reported once, ever: the issue text carries `fp:<id>`.

## Not done

Only the map page loads the reporter; the other pages have little script. No alert on a rise in a
known error's count.
