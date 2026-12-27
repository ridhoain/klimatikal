# data.klimatikal.com Worker

Sits on the route `data.klimatikal.com/*` in front of the R2 bucket the pipeline publishes to.
It edge-caches GET responses for as long as each object's own `Cache-Control` allows, sets the
CORS header per visitor for `https://klimatikal.com`, `https://www.klimatikal.com` and Pages
preview builds on `*.klimatikal.pages.dev` (the same origins as the R2 CORS rule; keep them in
step, `npx wrangler r2 bucket cors list klimatikal-data`), and shows the branded 404 page to a browser
that opens a missing address. The comment at the top of `worker.js` explains why the CORS
header is added by the Worker rather than cached from R2.

Until 27 December 2026 the Worker existed only in the Cloudflare dashboard (404 page only) and
the data host answered `cf-cache-status: DYNAMIC`, so every map texture came from R2.

## Deploy

    cd ops/data-worker
    npx wrangler deploy        # needs a wrangler login with Workers access to the account
    npx wrangler rollback      # back to the previous version

Tests: `node --test "tests/*.test.js"` from the repo root (`tests/data-worker.test.js`).

## Check after a deploy

    curl -sI -H 'Origin: https://klimatikal.com' https://data.klimatikal.com/latest.json

Look for `x-data-cache: MISS` then `HIT` on a second request, and
`access-control-allow-origin: https://klimatikal.com`. The cache is per data centre, so the
first visitor in each region still reaches R2. A newly published run is picked up within the
60 s `max-age` of `latest.json`; run files never change, so they never need purging.
