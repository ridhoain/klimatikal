// Steady trigger for the GitHub workflows whose schedule GitHub delays or drops (issue 65).
// A Cloudflare cron fires every 15 minutes and asks GitHub to run each due workflow now
// (workflow_dispatch). The workflows keep their own cron as a backup, so a missed Worker run is
// harmless, and every job below finds its work already done when the late backup run arrives.
//
// Two kinds of job:
//   every: n  -> every n-th 15-minute slot (1 = every 15 min, 2 = every 30 min)
//   at: [...] -> at these UTC times, each on a 15-minute slot ("07:45", never "07:52")
//
// The forecast jobs moved here on 27 December 2026: over the previous ~10 days GitHub started
// their scheduled runs a median of 4 to 6 hours late (OLR about 9 hours). Each time is the first
// slot after the upstream files appear, as measured in the workflow's own header comment; a build
// that starts a little early polls (IFS) or picks the previous run and finds it already published.
const REPO = "ridhoain/klimatikal";
const REF = "main";

export const JOBS = [
  { file: "aurora.yml", every: 1 },
  { file: "satellite-global.yml", every: 1 },
  { file: "uptime.yml", every: 1 },
  { file: "tropical.yml", every: 2 },
  // IFS open data: 00z and 12z complete about 07:34 and 19:34, 06z and 18z about 12:27 and 00:27.
  { file: "pipeline.yml", at: ["00:45", "07:45", "12:45", "19:45"] },
  // AIFS: about 25 minutes after the IFS build, as the old cron had it.
  { file: "aifs.yml", at: ["01:15", "08:15", "13:15", "20:15"] },
  // ENS: 00z and 12z land about 07:40 and 19:40.
  { file: "ens.yml", at: ["08:15", "20:15"] },
  // OLR monitor: needs the IFS 00z run (complete about 07:50).
  { file: "olr.yml", at: ["08:30"] },
  // GWIS fire danger: once-a-day maps, checked twice.
  { file: "fire.yml", at: ["05:30", "17:30"] },
  // CAMS SO2: 00z by 10:00, 12z by 22:00.
  { file: "so2.yml", at: ["10:45", "22:45"] },
  // IBTrACS: daily at most.
  { file: "ibtracs.yml", at: ["13:15"] },
];

const SLOT_MS = 15 * 60 * 1000;

// "HH:MM" (UTC) of the 15-minute slot that contains this time.
export function slotTime(scheduledTime) {
  const d = new Date(Math.floor(scheduledTime / SLOT_MS) * SLOT_MS);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export function due(scheduledTime, jobs = JOBS) {
  const slot = Math.floor(scheduledTime / SLOT_MS);
  const hhmm = slotTime(scheduledTime);
  return jobs.filter((j) => (j.every ? slot % j.every === 0 : j.at.includes(hhmm)));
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
