// Steady trigger for the GitHub workflows whose schedule GitHub keeps dropping (issue 65).
// A Cloudflare cron fires every 15 minutes and asks GitHub to run each workflow now (workflow_dispatch).
// The workflows keep their own cron as a backup, so a missed Worker run is harmless.
const REPO = "ridhoain/klimatikal";
const REF = "main";

// every: run when the 15-minute slot number is a multiple of this (1 = every 15 min, 2 = every 30 min)
const JOBS = [
  { file: "aurora.yml", every: 1 },
  { file: "satellite-global.yml", every: 1 },
  { file: "uptime.yml", every: 1 },
  { file: "tropical.yml", every: 2 },
];

export function due(scheduledTime) {
  const slot = Math.floor(scheduledTime / (15 * 60 * 1000));
  return JOBS.filter((j) => slot % j.every === 0);
}

async function dispatch(file, token) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${file}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "klimatikal-dispatcher",
    },
    body: JSON.stringify({ ref: REF }),
  });
  if (res.status !== 204) {
    throw new Error(`${file}: GitHub answered ${res.status} ${await res.text()}`);
  }
}

export default {
  async scheduled(event, env) {
    const results = await Promise.allSettled(due(event.scheduledTime).map((j) => dispatch(j.file, env.GITHUB_TOKEN)));
    const failed = results.filter((r) => r.status === "rejected");
    failed.forEach((r) => console.error(r.reason.message));
    if (failed.length) throw new Error(`${failed.length} dispatch(es) failed`);
  },
};
