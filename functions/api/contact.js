// Cloudflare Pages Function: POST /api/contact
// Checks the visitor with Turnstile, validates the fields, and sends the message
// to the site owner through Resend. The visitor's address goes in Reply-To, so
// replying in Zoho answers them directly.
//
// Settings (Cloudflare Pages -> Settings -> Variables and secrets):
//   RESEND_API_KEY    secret   Resend API key
//   TURNSTILE_SECRET  secret   Turnstile secret key
//   CONTACT_TO        text     where messages go (ar@klimatikal.com)
//   CONTACT_FROM      text     sender on a Resend-verified domain, e.g.
//                              Klimatikal contact <contact@klimatikal.com>
//
// Rate limit: each visitor (by IP) gets LIMIT attempts per WINDOW_S seconds; more are
// answered 429 before Turnstile or Resend are called. The count lives in the Cache API
// of the data centre that served the request, so it needs no extra setup, but a visitor
// who is routed through several data centres can get a few more tries. It is a brake on
// floods, not an exact quota.

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const clean = (s, max) => String(s ?? "").replace(/\r/g, "").trim().slice(0, max);
const oneLine = (s, max) => clean(s, max).replace(/\s*\n\s*/g, " ");
export const LIMIT = 3;
export const WINDOW_S = 600;

// Count this attempt for `ip`. Returns 0 when it may go ahead, else the seconds to wait.
export async function rateLimit(cache, ip, now = Date.now()) {
  const key = new Request(`https://rate-limit.invalid/contact/${encodeURIComponent(ip)}`);
  let state = null;
  try {
    const hit = await cache.match(key);
    if (hit) state = await hit.json();
  } catch {}
  if (!state || !(state.reset > now)) state = { n: 0, reset: now + WINDOW_S * 1000 };
  if (state.n >= LIMIT) return Math.max(1, Math.ceil((state.reset - now) / 1000));
  state.n += 1;
  try {
    await cache.put(key, new Response(JSON.stringify(state), {
      headers: { "cache-control": `max-age=${Math.max(1, Math.ceil((state.reset - now) / 1000))}` },
    }));
  } catch {}
  return 0;
}

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;

export async function onRequestPost({ request, env }) {
  if (!env.RESEND_API_KEY || !env.TURNSTILE_SECRET || !env.CONTACT_TO || !env.CONTACT_FROM) {
    return json({ ok: false, error: "The contact form is not configured yet." }, 503);
  }

  let data;
  try {
    const type = request.headers.get("content-type") || "";
    data = type.includes("application/json") ? await request.json() : Object.fromEntries(await request.formData());
  } catch {
    return json({ ok: false, error: "Could not read the form." }, 400);
  }

  // honeypot: real visitors never see or fill this field
  if (clean(data.website, 200)) return json({ ok: true });

  const email = oneLine(data.email, 200);
  const subject = oneLine(data.subject, 150);
  const message = clean(data.message, 5000);
  if (!EMAIL.test(email)) return json({ ok: false, error: "Please enter a valid email address.", field: "email" }, 400);
  if (!subject) return json({ ok: false, error: "Please enter a subject.", field: "subject" }, 400);
  if (message.length < 10) return json({ ok: false, error: "Please write a message of at least 10 characters.", field: "message" }, 400);

  // Rate limit before the paid and slow calls below. Honeypot hits and invalid forms
  // above cost nothing, so they are not counted.
  const ip = request.headers.get("CF-Connecting-IP");
  const cache = globalThis.caches?.default;
  if (ip && cache) {
    const wait = await rateLimit(cache, ip);
    if (wait) {
      const minutes = Math.ceil(wait / 60);
      return new Response(
        JSON.stringify({ ok: false, error: `Too many messages from your connection. Please wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again.` }),
        { status: 429, headers: { "content-type": "application/json", "cache-control": "no-store", "retry-after": String(wait) } },
      );
    }
  }

  const token = clean(data["cf-turnstile-response"] || data.turnstile, 4096);
  if (!token) return json({ ok: false, error: "Please complete the human check." }, 400);
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  let human = false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    human = (await r.json()).success === true;
  } catch {}
  if (!human) return json({ ok: false, error: "The human check failed. Please try again." }, 400);

  const text = `From: ${email}\nSubject: ${subject}\n\n${message}\n\n--\nSent from the contact form at klimatikal.com`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: env.CONTACT_FROM,
      to: [env.CONTACT_TO],
      reply_to: email,
      subject: `[Klimatikal consultation] ${subject}`,
      text,
    }),
  });
  if (!res.ok) return json({ ok: false, error: "The message could not be sent. Please try again in a moment." }, 502);
  return json({ ok: true });
}

export const onRequest = () => json({ ok: false, error: "Use POST." }, 405);
