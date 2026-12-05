import { definePlugin } from "emdash";
import { hash, issueFor, missingForPublish, readyEmail, rejectionReason } from "./logic.mjs";

const ADMIN_ROLE = 50;

export function atlasOpsPlugin(options = {}) {
  return {
    id: "atlas-ops",
    version: "0.2.0",
    format: "native",
    entrypoint: "plugin-atlas-ops",
    options,
  };
}

const env = (name, fallback = "") => (typeof process !== "undefined" && process.env?.[name]) || fallback;

export function createPlugin(options = {}) {
  const minRole = options.minPublishRole ?? ADMIN_ROLE;
  const cmsUrl = () => env("CMS_BASE_URL", "https://cms.klimatikal.com").replace(/\/$/, "");
  const adminUrl = (id) => `${cmsUrl()}/_emdash/admin/content/phenomena/${id}`;

  const refuse = (what) => ({
    cancel: true,
    reason: `Only an administrator can ${what} Atlas entries. Your changes are saved as a draft; ask the approver to publish.`,
  });

  async function who(ctx, actor) {
    if (!actor?.id) return "someone";
    try {
      const u = await ctx.users?.get(actor.id);
      return u?.name || u?.email || "a collaborator";
    } catch {
      return "a collaborator";
    }
  }

  async function entryName(ctx, collection, id, fallback) {
    try {
      const item = await ctx.content.get(collection, id);
      return { name: item?.data?.name_en || item?.data?.name_id || fallback, slug: item?.slug || fallback, data: item?.data || {} };
    } catch {
      return { name: fallback, slug: fallback, data: {} };
    }
  }

  async function github(ctx, path, body) {
    const token = env("GITHUB_TOKEN");
    if (!token) throw new Error("GITHUB_TOKEN is not set");
    const repo = env("GITHUB_REPO", "ridhoain/klimatikal");
    const res = await ctx.http.fetch(`https://api.github.com/repos/${repo}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "atlas-cms",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return res.json();
  }

  async function triggerBuild(ctx, reason) {
    const url = env("PAGES_DEPLOY_HOOK_URL");
    if (!url) return ctx.log.warn("PAGES_DEPLOY_HOOK_URL is not set; the site was not rebuilt", { reason });
    const res = await ctx.http.fetch(url, { method: "POST" });
    ctx.log.info("site rebuild requested", { reason, status: res.status });
  }

  return definePlugin({
    id: "atlas-ops",
    version: "0.2.0",
    capabilities: ["content:read", "users:read", "email:send", "network:request", "hooks.content-policy:register"],
    allowedHosts: ["api.github.com", "api.cloudflare.com"],
    hooks: {
      // Publishing and unpublishing are admin-only; publishing also needs complete text and photo credit.
      "content:beforePublish": async (event, ctx) => {
        const role = event.actor?.role;
        if (typeof role === "number" && role < minRole) return refuse("publish");
        const missing = missingForPublish(event.content?.data);
        if (missing.length) return { cancel: true, reason: rejectionReason(missing) };
      },
      "content:beforeUnpublish": async (event) => {
        const role = event.actor?.role;
        if (typeof role === "number" && role < minRole) return refuse("unpublish");
      },

      "content:afterSave": async (event, ctx) => {
        // EmDash passes the entry as { id, slug, status, data: { ...fields } }
        const c = event.content?.data ?? {};
        const id = String(event.content?.id ?? event.id ?? "");
        if (!id) return;
        try {
          // 1. review notice, once per tick of "Ready for review"
          if ("ready_for_review" in c) {
            const key = `ready:${id}`;
            const ticked = c.ready_for_review === true || c.ready_for_review === 1 || c.ready_for_review === "1";
            const unticked = c.ready_for_review === false || c.ready_for_review === 0 || c.ready_for_review === "0" || c.ready_for_review == null;
            ctx.log.info("review flag seen", { id, value: String(c.ready_for_review), ticked });
            if (ticked && !(await ctx.kv.get(key))) {
              const e = await entryName(ctx, event.collection, id, id);
              const mail = readyEmail({
                name: e.name,
                slug: e.slug,
                who: await who(ctx, event.actor),
                adminUrl: adminUrl(id),
                missing: missingForPublish(e.data),
              });
              await ctx.email.send({ to: env("ATLAS_NOTICE_TO", "atlas@klimatikal.com"), ...mail });
              await ctx.kv.set(key, { sent: Date.now() });
              ctx.log.info("review notice sent", { to: env("ATLAS_NOTICE_TO", "atlas@klimatikal.com"), id });
            } else if (unticked) {
              await ctx.kv.delete(key);
            }
          }
          // 2. animation request -> GitHub issue (new text opens an issue; edited text comments on it)
          if (typeof c.animation_request === "string" && c.animation_request.trim()) {
            const request = c.animation_request.trim();
            const key = `anim:${id}`;
            const rec = await ctx.kv.get(key);
            const h = hash(request);
            if (!rec || rec.hash !== h) {
              const e = await entryName(ctx, event.collection, id, id);
              const info = { name: e.name, slug: e.slug, request, adminUrl: adminUrl(id), who: await who(ctx, event.actor) };
              if (rec?.issue) {
                await github(ctx, `/issues/${rec.issue}/comments`, { body: `The request was updated:\n\n${request.split("\n").map((l) => `> ${l}`).join("\n")}` });
                await ctx.kv.set(key, { hash: h, issue: rec.issue });
              } else {
                const issue = await github(ctx, "/issues", issueFor(info));
                await ctx.kv.set(key, { hash: h, issue: issue.number });
                ctx.log.info("animation request filed", { slug: e.slug, issue: issue.number });
              }
            }
          }
        } catch (err) {
          // A failed notice must never lose the editor's save.
          ctx.log.error("atlas-ops afterSave failed", { message: String(err) });
        }
      },

      "content:afterPublish": async (event, ctx) => {
        try { await triggerBuild(ctx, "publish"); } catch (err) { ctx.log.error("rebuild trigger failed", { message: String(err) }); }
      },
      "content:afterUnpublish": async (event, ctx) => {
        try { await triggerBuild(ctx, "unpublish"); } catch (err) { ctx.log.error("rebuild trigger failed", { message: String(err) }); }
      },
    },
  });
}

export default createPlugin;
