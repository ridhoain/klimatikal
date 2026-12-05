import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import { access, d1, r2 } from "@emdash-cms/cloudflare";
import { defineConfig } from "astro/config";
import emdash from "emdash/astro";
import { atlasOpsPlugin } from "plugin-atlas-ops";

export default defineConfig({
	output: "server",
	adapter: cloudflare(),
	image: {
		layout: "constrained",
		responsiveStyles: true,
	},
	integrations: [
		react(),
		emdash({
			database: d1({ binding: "DB", session: "auto", coalesce: true }),
			storage: r2({ binding: "MEDIA" }),
			// TEAM_NAME = your Zero Trust team name; the audience tag comes from env CF_ACCESS_AUDIENCE.
			// defaultRole 40 = Editor: edits everything. Publishing is admin-only, enforced by plugin-atlas-ops.
			plugins: [atlasOpsPlugin()],
			auth: access({ teamDomain: "wandering-sunset-a3aa.cloudflareaccess.com", defaultRole: 40 }),
		}),
	],
	devToolbar: { enabled: false },
});
