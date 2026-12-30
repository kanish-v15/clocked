// The starter habits offered at sign-up. The same list as the prototype.
export type Area = "fitness" | "sleep" | "diet" | "work" | "mind";
export type Kind = "count" | "once" | "sleep" | "meal" | "weigh";

export type HabitDraft = {
  id: string;
  name: string;
  area: Area;
  unit: string;
  goal: number;
  step: number;
  kind: Kind;
  days?: number[];
  ramp?: { by: number; to: number } | null;
};

export type StarterHabit = HabitDraft & { emb: string; sub: string };

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
export const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

export const STARTERS: StarterHabit[] = [
  { id: "push", name: "Pushups", area: "fitness", unit: "reps", goal: 100, step: 10, kind: "count", emb: "100", sub: "100 a day, 10 a tap" },
  { id: "steps", name: "Steps", area: "fitness", unit: "steps", goal: 8000, step: 1000, kind: "count", emb: "8K", sub: "8,000 a day" },
  { id: "gym", name: "Gym", area: "fitness", unit: "times", goal: 1, step: 1, kind: "once", days: [0, 2, 4], emb: "GYM", sub: "Mon, Wed, Fri" },
  { id: "sleep", name: "Sleep", area: "sleep", unit: "hours", goal: 1, step: 1, kind: "sleep", emb: "7H", sub: "Log it each morning" },
  { id: "water", name: "Water", area: "diet", unit: "glasses", goal: 8, step: 1, kind: "count", emb: "8", sub: "8 glasses a day" },
  { id: "meals", name: "Meals", area: "diet", unit: "meals", goal: 3, step: 1, kind: "meal", emb: "3", sub: "Type what you ate and the calories" },
  { id: "weigh", name: "Weigh-in", area: "diet", unit: "kg", goal: 1, step: 1, kind: "weigh", days: [0], emb: "KG", sub: "Mondays. Only you see it" },
  { id: "focus", name: "Focus", area: "work", unit: "min", goal: 240, step: 25, kind: "count", days: [0, 1, 2, 3, 4], emb: "4H", sub: "4 hours on weekdays" },
  { id: "read", name: "Read", area: "mind", unit: "pages", goal: 20, step: 5, kind: "count", emb: "20", sub: "20 pages a day" },
];

export const COLORS = ["#2442ff", "#ffd23f", "#ff8a3d", "#ff3d6e", "#1f9d55", "#9fb3ff", "#e2c4ff", "#0d0f1a"];

export const RESERVED_HANDLES = ["clocked", "sarge", "admin", "support", "help", "team"];
export const HANDLE_RULE = /^[a-z0-9._]{3,20}$/;

export function habitSummary(h: { kind: Kind; unit: string; goal: number }): string {
  if (h.kind === "sleep") return "Hours slept";
  if (h.kind === "weigh") return "Weigh-in, only you see it";
  if (h.kind === "meal") return `${h.goal} meals, calories typed`;
  if (h.kind === "once") return "Done or not";
  if (h.unit === "min") return `${Math.floor(h.goal / 60)}:${String(h.goal % 60).padStart(2, "0")} a day`;
  return `${Number(h.goal).toLocaleString("en-US")} ${h.unit} a day`;
}
