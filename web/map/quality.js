// How much drawing work the device can take. Every device starts with the full picture, unless it reports
// little memory or was found slow on an earlier visit; the frame rate is then watched, and a device that
// cannot keep up steps down: a coarser drawing buffer, fewer wind streaks, and at the last tier no 16-bit
// refinement of the wind speed colours. The forecast values and the readouts are the same at every tier.

// ratio: the most device pixels drawn per CSS pixel; particles: share of the streaks; fine: load the 16-bit picture
export const TIERS = [
  { ratio: Infinity, particles: 1, fine: true },
  { ratio: 1.5, particles: 0.5, fine: true },
  { ratio: 1, particles: 0.25, fine: false },
];
const WARMUP_MS = 1500;       // the first moments after the picture appears are busy with other loading
const WINDOW = 30;            // frames in one measurement; the median ignores a few slow ones
const WINDOW_MS = 4000;       // on a very slow device do not wait for all 30
const SLOW_MS = 45, VERY_SLOW_MS = 100;   // phones in battery saver run at 33 ms on purpose, so that is not slow
const KEEP_MS = 7 * 864e5;    // a slow result is remembered for a week, then the device gets a fresh start
const KEY = "klimatikal.drawtier";

export function median(list) {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function nextTier(tier, frameMs) {
  const down = frameMs >= VERY_SLOW_MS ? 2 : frameMs >= SLOW_MS ? 1 : 0;
  return Math.min(TIERS.length - 1, tier + down);
}

export function firstTier({ saved, memory, touch, now }) {
  if (saved && Number.isInteger(saved.tier) && TIERS[saved.tier] && now - saved.at < KEEP_MS) return saved.tier;
  return touch && memory && memory <= 4 ? 1 : 0;      // deviceMemory is absent in Safari and Firefox: full quality
}

export class Quality {
  constructor() {
    const forced = new URLSearchParams(location.search).get("tier");      // ?tier=0..2 fixes it, for testing
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* private window */ }
    this.forced = forced !== null && !!TIERS[forced];
    this.tier = this.forced ? +forced
      : firstTier({ saved, memory: navigator.deviceMemory, touch: matchMedia("(pointer: coarse)").matches, now: Date.now() });
    this.gaps = []; this.last = 0; this.since = 0;
  }

  get spec() { return TIERS[this.tier]; }
  pixelRatio() { return Math.min(window.devicePixelRatio || 1, this.spec.ratio); }

  // Called once per drawn frame. True when the tier has just changed.
  frame(now) {
    if (this.forced || this.tier === TIERS.length - 1) return false;
    const gap = now - this.last;
    this.last = now;
    if (!this.since || gap > 1000) { this.since = now; this.gaps = []; return false; }   // first frame, or back from a hidden tab
    if (gap < 4 || now - this.since < WARMUP_MS) return false;                           // an extra repaint, not a new frame
    this.gaps.push(gap);
    if (this.gaps.length < WINDOW && now - this.since < WARMUP_MS + WINDOW_MS) return false;
    const tier = nextTier(this.tier, median(this.gaps));
    this.gaps = []; this.since = now;
    if (tier === this.tier) return false;
    this.tier = tier;
    try { localStorage.setItem(KEY, JSON.stringify({ tier, at: Date.now() })); } catch { /* private window */ }
    return true;
  }
}
