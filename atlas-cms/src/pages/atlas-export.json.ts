import type { APIRoute } from "astro";
import { getEmDashCollection } from "emdash";

export const prerender = false;

// Public, read-only: PUBLISHED entries only. Same shape the converter reads from `emdash export-seed`.
const FIELDS = ["name_id","name_en","name_local","scale","documentation","place_id","place_en","lat","lon",
  "summary_id","summary_en","scientific_id","scientific_en","caveat_id","caveat_en",
  "local_knowledge_id","local_knowledge_en","local_knowledge_source","sources"];

// Deliberately NOT exported: animation_request and ready_for_review (internal), curator_notes (stay in the repo).
export const GET: APIRoute = async ({ request }) => {
  const origin = new URL(request.url).origin;
  const out: unknown[] = [];
  let cursor: string | undefined;
  do {
    const { entries, nextCursor } = await getEmDashCollection("phenomena", { limit: 100, cursor });
    for (const e of entries) {
      const data: Record<string, unknown> = {};
      for (const f of FIELDS) if (e.data[f] !== undefined && e.data[f] !== null && e.data[f] !== "") data[f] = e.data[f];
      // EmDash strips `src` from locally stored media, so build the address from the storage key.
      const photo = e.data.photo as { src?: string; previewUrl?: string; meta?: { storageKey?: string } } | null | undefined;
      const photoSrc = photo?.src
        ?? (photo?.meta?.storageKey ? `/_emdash/api/media/file/${photo.meta.storageKey}` : undefined)
        ?? photo?.previewUrl;
      if (photoSrc) {
        data.photo_url = new URL(photoSrc, origin).href;
        for (const f of ["photo_alt", "photo_credit", "photo_licence"]) if (e.data[f]) data[f] = e.data[f];
      }
      out.push({ slug: e.id, status: "published", data });
    }
    cursor = nextCursor;
  } while (cursor);
  return new Response(JSON.stringify({ content: { phenomena: out } }), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
};
