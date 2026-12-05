# atlas-cms

EmDash CMS for Atlas Cuaca, on Cloudflare Workers (D1 + R2), behind Cloudflare Access. Collaborators: see `GUIDE.md`.
The site build reads `/atlas-export.json` and runs `atlas/from_cms.py` then `atlas/build_site.py`.

## Plugin (`plugin/`, `plugin-atlas-ops`)
- Only an administrator can publish or unpublish; publishing is refused until scientific texts (and photo credit/citation, if a photo exists) are filled.
- "Ready for review" tick: one email to `ATLAS_NOTICE_TO` (default atlas@klimatikal.com).
- Animation request text: opens a GitHub issue labelled `needs-triage`; edits comment on the same issue.
- Publish/unpublish: calls the Pages deploy hook.
- Tests: `cd plugin && node --test test/`

## Secrets (`wrangler secret put <NAME>`)
| Name | Value |
|---|---|
| `CF_ACCESS_AUDIENCE` | AUD tag of the Access app |
| `EMAIL_SMTP_HOST` / `EMAIL_SMTP_PORT` | `smtp.zoho.com` / `465` |
| `EMAIL_SMTP_USER` / `EMAIL_SMTP_PASS` | Zoho sender account and app password |
| `EMAIL_SMTP_FROM_EMAIL` | sender address |
| `GITHUB_TOKEN` | fine-grained token, Issues read/write on one repo only |
| `GITHUB_REPO` | `ridhoain/klimatikal` |
| `PAGES_DEPLOY_HOOK_URL` | Pages deploy hook |
| `ATLAS_NOTICE_TO`, `CMS_BASE_URL` | optional overrides |

## Deploy (you run these)
1. `npx wrangler d1 create atlas-cms`, paste the id into `wrangler.jsonc`; `npx wrangler r2 bucket create atlas-cms-media`.
2. Access app for `cms.klimatikal.com` with email OTP for the collaborators. Browser-rendering toggle must be OFF. Add a second Access app with a Bypass policy for path `/_emdash/api/media/file/*` so the site build can download photos.
3. Set secrets, then `npm run deploy`.
4. First person to finish setup becomes Admin (you). Collaborators get Editor by default (`defaultRole: 40`).
5. The seven existing entries are in `seed/atlas.json` and load with the seed at first setup. Check the Phenomena list; if empty, run `npx emdash seed seed/atlas.json` against the deployed database.
6. Pages build command: `python3 atlas/from_cms.py --url https://cms.klimatikal.com/atlas-export.json && python3 atlas/build_site.py`. Then stop committing `web/atlas-cuaca`.

## Not yet verified
Email delivery through Zoho, GitHub issue creation with a real token, and photo download through the Bypass app have only been tested with mocks (plugin tests) or in the earlier throwaway deployment, not in this exact build.
