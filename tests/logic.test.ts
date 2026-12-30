import { describe, expect, it } from "vitest";
import { addDays, appDay, dowOf, localMinutes } from "../lib/day";
import { DISTRESS, dayPct, isDone, parseLogs, rollDay, type Habit, type StreakState } from "../lib/logic";
import { planFrom } from "../lib/plan";

const H = (o: Partial<Habit>): Habit => ({ id: "h", name: "Pushups", unit: "reps", kind: "count", goal: 100, step: 10, days: [0, 1, 2, 3, 4, 5, 6], area: "fitness", ...o });
const fresh = (o: Partial<StreakState> = {}): StreakState => ({ streak: 0, best: 0, clocked_days: 0, rank_days: o.clocked_days ?? 0, rank: 0, miss_run: 0, comebacks: 0, comeback_week: null, at_risk: null, broken: null, ...o });

describe("the day ends at 4 am", () => {
  it("counts 2:30 am in India as the day before", () => {
    // 21:00 UTC on 2 Nov is 2:30 am on 3 Nov in India
    expect(appDay("Asia/Kolkata", new Date("2026-11-02T21:00:00Z"))).toBe("2026-11-02");
  });
  it("starts the new day at 4 am", () => {
    expect(appDay("Asia/Kolkata", new Date("2026-11-02T22:45:00Z"))).toBe("2026-11-03");
  });
  it("reads the local clock", () => {
    expect(localMinutes("Asia/Kolkata", new Date("2026-11-02T15:00:00Z"))).toBe(20 * 60 + 30);
  });
  it("knows 2 Nov 2026 is a Monday", () => expect(dowOf("2026-11-02")).toBe(0));
});

describe("done-ness", () => {
  it("needs the full goal, or the minimum when one is set", () => {
    expect(isDone(H({}), { value: 90 })).toBe(false);
    expect(isDone(H({}), { value: 100 })).toBe(true);
    expect(isDone(H({}), { value: 50, min_goal: 50 })).toBe(true);
  });
  it("leaves rest days and weigh-ins out of the day", () => {
    const habits = [H({ id: "a" }), H({ id: "b", days: [2] }), H({ id: "c", kind: "weigh", unit: "kg", goal: 1 })];
    const rows = new Map([["a", { value: 100 }]]);
    expect(dayPct(habits, rows, "2026-11-02")).toEqual({ done: 1, total: 1, pct: 100 });
  });
});

describe("streaks", () => {
  const mon = "2026-11-02";
  it("grows on a full day", () => {
    const r = rollDay(fresh({ streak: 3, clocked_days: 3 }), mon, { allDone: true, anyDone: true, paused: false });
    expect(r.state.streak).toBe(4);
  });
  it("puts the streak at risk on the first miss of the week, and a comeback saves it", () => {
    const miss = rollDay(fresh({ streak: 5, clocked_days: 5 }), mon, { allDone: false, anyDone: true, paused: false });
    expect(miss.state.at_risk).toEqual({ missDay: mon, streak: 5 });
    const back = rollDay(miss.state, addDays(mon, 1), { allDone: true, anyDone: true, paused: false });
    expect(back.state.streak).toBe(6);
    expect(back.comeback).toBe(true);
  });
  it("breaks when the comeback day is missed too", () => {
    const miss = rollDay(fresh({ streak: 5 }), mon, { allDone: false, anyDone: true, paused: false });
    const again = rollDay(miss.state, addDays(mon, 1), { allDone: false, anyDone: true, paused: false });
    expect(again.state.streak).toBe(0);
    expect(again.state.broken?.streak).toBe(5);
  });
  it("allows only one comeback a week", () => {
    let s = fresh({ streak: 5 });
    s = rollDay(s, mon, { allDone: false, anyDone: true, paused: false }).state;
    s = rollDay(s, addDays(mon, 1), { allDone: true, anyDone: true, paused: false }).state;
    s = rollDay(s, addDays(mon, 2), { allDone: false, anyDone: true, paused: false }).state;
    expect(s.streak).toBe(0);
  });
  it("freezes on a paused day", () => {
    const r = rollDay(fresh({ streak: 9 }), mon, { allDone: false, anyDone: false, paused: true });
    expect(r.state.streak).toBe(9);
    expect(r.state.broken).toBeNull();
  });
  it("ranks up at 7 clocked days and drops after a full empty week", () => {
    const up = rollDay(fresh({ streak: 6, clocked_days: 6 }), mon, { allDone: true, anyDone: true, paused: false });
    expect(up.state.rank).toBe(1);
    let s = up.state;
    for (let i = 1; i <= 7; i++) s = rollDay(s, addDays(mon, i), { allDone: false, anyDone: false, paused: false }).state;
    expect(s.rank).toBe(0);
    for (let i = 8; i <= 13; i++) s = rollDay(s, addDays(mon, i), { allDone: true, anyDone: true, paused: false }).state;
    expect(s.rank).toBe(0);
    s = rollDay(s, addDays(mon, 14), { allDone: true, anyDone: true, paused: false }).state;
    expect(s.rank).toBe(1);
  });
});

describe("typed logs", () => {
  const habits = [H({ id: "p" }), H({ id: "w", name: "Water", unit: "glasses", goal: 8, step: 1 }), H({ id: "g", name: "Gym", unit: "times", kind: "once", goal: 1, step: 1 })];
  it("reads several logs from one sentence", () => {
    expect(parseLogs("40 pushups, 2 glasses and hit the gym", habits).map(l => l.habitId).sort()).toEqual(["g", "p", "w"]);
  });
  it("ignores sentences with no logs", () => expect(parseLogs("hello sarge", habits)).toEqual([]));
});

describe("safety", () => {
  it("spots someone who is struggling", () => {
    expect(DISTRESS.test("honestly I can't do this anymore")).toBe(true);
    expect(DISTRESS.test("I hate myself for skipping")).toBe(true);
  });
  it("doesn't treat ordinary tiredness as distress", () => expect(DISTRESS.test("so tired today")).toBe(false));
  it("caps weight-loss plans at 1 kg a week", () => {
    const p = planFrom("lose 10 kg in 4 weeks");
    expect(p?.title).toBe("Lose 4 kg in 4 weeks");
    expect(p?.capped).toBeTruthy();
  });
});

