// Pure helpers for plugin-atlas-ops. No EmDash imports, so they can be unit-tested with plain node.

const filled = (v) => typeof v === "string" && v.trim() !== "";

/** What an entry still needs before it can go live. Returns human-readable items. */
export function missingForPublish(data = {}) {
  const missing = [];
  // build_atlas.py needs both languages whenever a pair is present
  const pairs = [
    ["scientific", "Scientific text", true],
    ["summary", "Summary", false],
    ["caveat", "Caveat", false],
    ["local_knowledge", "Local knowledge", false],
  ];
  for (const [key, label, required] of pairs) {
    const id = filled(data[`${key}_id`]);
    const en = filled(data[`${key}_en`]);
    if (required && !id) missing.push(`${label} (Indonesian)`);
    if (required && !en) missing.push(`${label} (English)`);
    if (!required && id !== en) missing.push(`${label}: fill both Indonesian and English, or leave both empty`);
  }
  if (data.photo) {
    if (!filled(data.photo_alt)) missing.push("Photo: description of what it shows");
    if (!filled(data.photo_credit)) missing.push("Photo credit");
    if (!filled(data.photo_licence)) missing.push("Photo citation / licence");
  }
  return missing;
}

/** Short stable hash (FNV-1a) used to notice that a request text changed. */
export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

export function rejectionReason(items) {
  const text = "Before this can go live: " + items.join("; ") + ".";
  return text.length <= 500 ? text : text.slice(0, 497) + "...";
}

export function readyEmail({ name, slug, who, adminUrl, missing }) {
  const lines = [
    `${who} marked "${name}" as ready for review.`,
    "",
    `Open it: ${adminUrl}`,
    "",
    missing.length
      ? "Still missing before it can be published:\n- " + missing.join("\n- ")
      : "Nothing is missing; it can be published.",
  ];
  return { subject: `[Atlas Cuaca] Ready for review: ${name} (${slug})`, text: lines.join("\n") };
}

export function issueFor({ name, slug, request, adminUrl, who }) {
  return {
    title: `Animation request: ${name} (${slug})`,
    body: [
      `A collaborator asked for an animated figure for **${name}** (\`${slug}\`).`,
      "",
      `Requested by: ${who}`,
      `Entry in the CMS (sign-in required): ${adminUrl}`,
      "",
      "### Request, in their words",
      "",
      request.trim().split("\n").map((l) => `> ${l}`).join("\n"),
      "",
      "### For triage",
      "- Which existing diagram type is closest (`foehn`, `coldair`, `synoptic`, `frost`, `cens`, `fogbasin`, `squall`) or is a new type needed?",
      "- What data does it need, and is it freely licensed?",
      "- Output: a `diagram` block in `atlas/phenomena/" + slug + ".json` (and data under `atlas/diagrams/`), reviewed in a pull request.",
    ].join("\n"),
    labels: ["needs-triage"],
  };
}
