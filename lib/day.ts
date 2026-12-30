// A person's day ends at 4 am in their own time zone. Logs before 4 am count for the day before.
export const DAY_START_MIN = 240;

function partsIn(tz: string, at: Date) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(at).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** The person's current day as YYYY-MM-DD. */
export function appDay(tz: string, now = new Date()): string {
  return partsIn(tz, new Date(now.getTime() - DAY_START_MIN * 60_000)).date;
}

/** Minutes since midnight on the person's clock. */
export function localMinutes(tz: string, now = new Date()): number {
  return partsIn(tz, now).minutes;
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b + "T12:00:00Z").getTime() - new Date(a + "T12:00:00Z").getTime()) / 86400000);
}

/** Monday is 0, Sunday is 6. */
export function dowOf(day: string): number {
  return (new Date(day + "T12:00:00Z").getUTCDay() + 6) % 7;
}

/** A number that changes every Monday, for the one-comeback-a-week rule. */
export function weekOf(day: string): number {
  return Math.floor((daysBetween("2024-01-01", day)) / 7); // 1 Jan 2024 was a Monday
}

export function monthOf(day: string): number {
  const [y, m] = day.split("-").map(Number);
  return y * 12 + (m - 1);
}

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function t12(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  let h = Math.floor(m / 60);
  const mi = m % 60, ap = h >= 12 ? "pm" : "am";
  h = h % 12 || 12;
  return `${h}${mi ? ":" + String(mi).padStart(2, "0") : ""} ${ap}`;
}

export function hm(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(Math.round(minutes % 60)).padStart(2, "0")}`;
}
