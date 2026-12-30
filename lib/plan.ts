import { STARTERS, type HabitDraft } from "./habits";

// Sarge's plan from a goal. In this version it follows fixed rules, the same ones as the prototype.
// The safety numbers apply: weight loss never faster than 1 kg a week.
export const PACE_KG_PER_WEEK = 1;
export const CALORIE_FLOOR = 1200;

export type Plan = { title: string; capped: string | null; lines: [string, string][]; habits: HabitDraft[] };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function weeksUntil(text: string, now = new Date()): number {
  const t = text.toLowerCase();
  let m = t.match(/in\s+(\d+)\s*weeks?/);
  if (m) return Math.max(1, +m[1]);
  m = t.match(/in\s+(\d+)\s*months?/);
  if (m) return Math.max(1, Math.round(+m[1] * 4.3));
  const i = MONTHS.findIndex(x => new RegExp("\\b" + x).test(t));
  if (i >= 0) {
    let target = new Date(now.getFullYear(), i, 15);
    if (target <= now) target = new Date(now.getFullYear() + 1, i, 15);
    return Math.max(1, Math.round((target.getTime() - now.getTime()) / (7 * 86400000)));
  }
  return 12;
}

const starter = (id: string): HabitDraft => {
  const s = STARTERS.find(x => x.id === id)!;
  return { id: s.id, name: s.name, area: s.area, unit: s.unit, goal: s.goal, step: s.step, kind: s.kind, days: s.days };
};

export function planFrom(text: string, now = new Date()): Plan | null {
  const t = text.toLowerCase();
  const wk = weeksUntil(text, now);
  let m: RegExpMatchArray | null;
  if ((m = t.match(/run\s*(?:a\s*)?(\d+(?:\.\d+)?)\s*k/))) {
    const k = +m[1], start = Math.min(2, k), step = Math.max(0.5, Math.round(((k - start) / Math.max(1, wk - 1)) * 2) / 2);
    return {
      title: `Run ${k} km in ${wk} weeks`, capped: null,
      lines: [["Run", `Tue, Thu, Sat. Start at ${start} km`], ["Each week", `+${step} km on every run`], [`Week ${wk}`, `${k} km`]],
      habits: [{ id: "run", name: "Run", area: "fitness", unit: "km", goal: start, step: 0.5, kind: "count", days: [1, 3, 5], ramp: { by: step, to: k } }],
    };
  }
  if ((m = t.match(/lose\s*(\d+(?:\.\d+)?)\s*(?:kg|kilo)/))) {
    const want = +m[1], max = Math.floor(wk * PACE_KG_PER_WEEK), kg = Math.min(want, max);
    return {
      title: `Lose ${kg} kg in ${wk} weeks`,
      capped: want > max ? `That's faster than 1 kg a week. I've planned ${kg} kg by then instead.` : null,
      lines: [["Weigh-in", "Mondays. Only you see it"], ["Steps", "8,000 a day"], ["Meals", `Type them. Never under ${CALORIE_FLOOR.toLocaleString("en-US")} kcal`]],
      habits: [starter("weigh"), starter("steps"), starter("meals")],
    };
  }
  if ((m = t.match(/(\d+)\s*push/))) {
    const n = +m[1], start = Math.max(10, Math.min(n, Math.round(n / 2 / 10) * 10)), step = Math.max(5, Math.round((n - start) / Math.max(1, wk - 1) / 5) * 5);
    return {
      title: `${n} pushups a day in ${wk} weeks`, capped: null,
      lines: [["Pushups", `${start} a day to start`], ["Each week", `+${step} a day`], [`Week ${wk}`, `${n} a day`]],
      habits: [{ ...starter("push"), goal: start, ramp: { by: step, to: n } }],
    };
  }
  if (/read|book/.test(t)) {
    const b = +((t.match(/(\d+)\s*books?/) || [0, 0])[1]);
    const pages = b ? Math.min(60, Math.ceil((b * 280) / (wk * 7))) : 20;
    return { title: b ? `${b} books in ${wk} weeks` : "Read every day", capped: null, lines: [["Read", `${pages} pages a day`], ["Sarge", "Asks for the page count at 10 pm"]], habits: [{ ...starter("read"), goal: pages }] };
  }
  if (/sleep|bed|wake/.test(t)) return { title: "Sleep 7 hours", capped: null, lines: [["Sleep", "Log it every morning"], ["Quiet hours", "From 11 pm, Sarge goes silent"]], habits: [starter("sleep")] };
  return null;
}
