# Contact form: setup

The form on `/en/contact-us/` and `/id/contact-us/` posts to `functions/api/contact.js` (a Cloudflare Pages
Function). It checks Cloudflare Turnstile, validates the fields, and sends the message
through Resend to the owner's mailbox, with the visitor's address in Reply-To.

It does nothing until these are set. Never paste secret keys into chat or commit them.

1. **Resend** (resend.com, free: 100 emails/day). Domains -> Add Domain -> `klimatikal.com`.
   Add the DNS records it lists in Cloudflare DNS (they sit on a `send` subdomain and do
   not touch Zoho mail), then Verify. API Keys -> create one with "Sending access".
2. **Turnstile** (Cloudflare dashboard -> Turnstile -> Add widget). Hostnames:
   `klimatikal.com` and `www.klimatikal.com`. Mode: Managed. You get a **site key**
   (public) and a **secret key** (private).
3. **Pages settings** (Workers & Pages -> klimatikal -> Settings -> Variables and
   secrets, Production):
   - `RESEND_API_KEY` (secret), `TURNSTILE_SECRET` (secret)
   - `CONTACT_TO` = `ar@klimatikal.com`
   - `CONTACT_FROM` = `Klimatikal contact <contact@klimatikal.com>`
   Add the same under Preview if you want to try a branch preview.
4. Put the Turnstile **site key** in `web/en/contact-us/index.html` and `web/id/contact-us/index.html`, replacing
   `0x4AAAAAAF-couHucToTy3jJ`, then push.

Test: send yourself a message from the live page; it should arrive within a minute,
and Reply should go to the address typed in the form.

## Rate limit

Each visitor (by IP) gets 3 attempts per 10 minutes; the next gets a 429 with "Too many
messages from your connection. Please wait N minutes and try again." It is checked after
the form validates and before Turnstile and Resend are called, so a flood costs neither.
Honeypot hits and invalid forms are not counted. The count is kept in the Cache API of the
data centre that served the request, so it needs no setup, but a visitor routed through
several data centres can get a few more tries; it is a brake on floods, not an exact
quota. To change it, edit `LIMIT` and `WINDOW_S` in `functions/api/contact.js`. Tests:
`node --test "tests/*.test.js"`.
