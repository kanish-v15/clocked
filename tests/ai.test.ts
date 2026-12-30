import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/claude", () => ({ askClaude: vi.fn(async () => ({ reply: "from claude", logs: [], excuse: false, memory: null })) }));
vi.mock("../lib/supabase", () => ({ db: () => ({ from: () => ({ insert: async () => ({}) }) }) }));

import { askAI } from "../lib/ai";
import { askClaude } from "../lib/claude";
import { grokResting, resetGrokForTests, strictSchema } from "../lib/grok";
import { Reply } from "../lib/sarge";

const ask = () => askAI({ kind: "sarge", system: "test", turns: [{ role: "user", content: "did 40 pushups" }], schema: Reply });
const grokSays = (status: number, content?: unknown, headers: Record<string, string> = {}) =>
  vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }), { status, headers }));
const good = { reply: "from grok", logs: [{ habit_id: "h", amount: 40, mode: "add" }], excuse: false, memory: null };

beforeEach(() => { process.env.XAI_API_KEY = "test-key"; resetGrokForTests(); vi.mocked(askClaude).mockClear(); });
afterEach(() => { delete process.env.XAI_API_KEY; vi.unstubAllGlobals(); });

describe("Grok first, Claude when Grok is out", () => {
  it("uses Grok's reply when it answers", async () => {
    vi.stubGlobal("fetch", grokSays(200, good));
    expect((await ask())?.reply).toBe("from grok");
    expect(askClaude).not.toHaveBeenCalled();
  });
  it("switches to Claude when Grok's allowance is used up, and stops asking Grok for a while", async () => {
    const f = grokSays(429, undefined, { "retry-after": "120" });
    vi.stubGlobal("fetch", f);
    expect((await ask())?.reply).toBe("from claude");
    expect(grokResting()).toBe(true);
    await ask();
    expect(f).toHaveBeenCalledTimes(1);
    expect(askClaude).toHaveBeenCalledTimes(2);
  });
  it("switches to Claude when Grok's reply is the wrong shape", async () => {
    vi.stubGlobal("fetch", grokSays(200, { reply: 5 }));
    expect((await ask())?.reply).toBe("from claude");
  });
  it("switches to Claude when Grok is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network"); }));
    expect((await ask())?.reply).toBe("from claude");
  });
  it("goes straight to Claude with no Grok key", async () => {
    delete process.env.XAI_API_KEY;
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect((await ask())?.reply).toBe("from claude");
    expect(f).not.toHaveBeenCalled();
  });
  it("sends Grok a schema its strict mode accepts", () => {
    const s = strictSchema(Reply) as { additionalProperties: boolean; required: string[]; properties: { logs: { items: { additionalProperties: boolean; required: string[] } } } };
    expect(s.additionalProperties).toBe(false);
    expect(s.required.sort()).toEqual(["excuse", "logs", "memory", "reply"]);
    expect(s.properties.logs.items.additionalProperties).toBe(false);
    expect(s.properties.logs.items.required.sort()).toEqual(["amount", "habit_id", "mode"]);
  });
});

import { pickLogs } from "../lib/sarge";
describe("the safety net under the model's logs", () => {
  const habits = [
    { id: "g", name: "Gym", unit: "times", kind: "once" as const, goal: 1, step: 1, days: [0, 1, 2, 3, 4, 5, 6], area: "fitness", position: 0, ramp: null, locked: false },
    { id: "p", name: "Pushups", unit: "reps", kind: "count" as const, goal: 100, step: 10, days: [0, 1, 2, 3, 4, 5, 6], area: "fitness", position: 1, ramp: null, locked: false },
  ];
  it("catches a done habit the model missed", () => expect(pickLogs({ logs: [] }, "just got back from the gym", habits)).toEqual([{ habitId: "g", set: 1, add: undefined }]));
  it("never logs a plan", () => expect(pickLogs({ logs: [] }, "I'm going to do 40 pushups later", habits)).toEqual([]));
  it("never logs yesterday", () => expect(pickLogs({ logs: [] }, "did 40 pushups yesterday", habits)).toEqual([]));
  it("doesn't double up when the model logged", () => expect(pickLogs({ logs: [{ habit_id: "p", amount: 40, mode: "add" }] }, "did 40 pushups", habits)).toEqual([{ habitId: "p", add: 40 }]));
});
