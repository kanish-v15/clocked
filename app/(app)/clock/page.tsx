import ClockIn, { type ClockHabit } from "@/components/ClockIn";
import { addDays, appDay, localMinutes } from "@/lib/day";
import { currentUser } from "@/lib/supabase-server";
import { isPaused, loadHabits, loadRows } from "@/lib/today";

export default async function Clock({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { user, profile } = await currentUser();
  if (!user || !profile) return null;
  const today = appDay(profile.tz);
  const fixDays = [0, 1, 2].map(n => {
    const d = addDays(today, -n);
    return { day: d, label: n === 0 ? "Today" : n === 1 ? "Yesterday" : new Date(d + "T12:00:00Z").toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" }) };
  });
  const want = (await searchParams).day;
  const day = fixDays.some(f => f.day === want) ? want! : today;
  const [habits, rows] = await Promise.all([loadHabits(user.id), loadRows(user.id, day)]);
  return (
    <div className="center">
      <ClockIn
        userId={user.id}
        habits={habits.map(h => ({ id: h.id, name: h.name, unit: h.unit, kind: h.kind, goal: h.goal, step: h.step, days: h.days, area: h.area, locked: h.locked })) as ClockHabit[]}
        rows={Object.fromEntries(rows)}
        day={day} today={today} fixDays={fixDays}
        streak={profile.streak} rank={profile.rank} nowMin={localMinutes(profile.tz)}
        paused={isPaused(profile, today)}
      />
    </div>
  );
}
