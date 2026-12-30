// Local testing only: seeds three finished-setup people (asha, ben, chris @test.local) in one squad. It refuses to run against a real database.
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
const env = Object.fromEntries(fs.readFileSync(".env.development.local", "utf8").split("\n").filter(l => l.includes("=")).map(l => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const url = env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("127.0.0.1") && !url.includes("localhost")) throw new Error("Refusing: not the local database");
const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const people = [
  { email: "asha@test.local", name: "Asha", handle: "asha", color: "#2442ff", tone: "brutal" },
  { email: "ben@test.local", name: "Ben", handle: "ben", color: "#ffd23f", tone: "gentle" },
  { email: "chris@test.local", name: "Chris", handle: "chris", color: "#ff8a3d", tone: "brutal" },
];
const habits = [
  { name: "Pushups", area: "fitness", unit: "reps", kind: "count", goal: 100, step: 10, days: [0,1,2,3,4,5,6] },
  { name: "Water", area: "diet", unit: "glasses", kind: "count", goal: 8, step: 1, days: [0,1,2,3,4,5,6] },
  { name: "Gym", area: "fitness", unit: "times", kind: "once", goal: 1, step: 1, days: [0,2,4] },
  { name: "Sleep", area: "sleep", unit: "hours", kind: "sleep", goal: 1, step: 1, days: [0,1,2,3,4,5,6] },
  { name: "Meals", area: "diet", unit: "meals", kind: "meal", goal: 3, step: 1, days: [0,1,2,3,4,5,6] },
  { name: "Weigh-in", area: "diet", unit: "kg", kind: "weigh", goal: 1, step: 1, days: [0] },
];
const ids = [];
for (const p of people) {
  const { data: list } = await db.auth.admin.listUsers();
  let u = list.users.find(x => x.email === p.email);
  if (!u) u = (await db.auth.admin.createUser({ email: p.email, email_confirm: true })).data.user;
  ids.push(u.id);
  await db.from("profiles").update({ name: p.name, handle: p.handle, color: p.color, tone: p.tone, oath: "Show up every day", adult_at: new Date().toISOString(), backup_me: true, backup_help: true, setup_done: true }).eq("id", u.id);
  await db.from("habits").delete().eq("user_id", u.id);
  await db.from("habits").insert(habits.map((h, i) => ({ ...h, user_id: u.id, position: i })));
}
await db.from("squad_members").delete().in("user_id", ids);
await db.from("squads").delete().eq("captain_id", ids[0]);
const { data: sq } = await db.from("squads").insert({ name: "Grind Squad", captain_id: ids[0] }).select("id").single();
await db.from("squad_members").insert(ids.map(id => ({ squad_id: sq.id, user_id: id })));
console.log(JSON.stringify({ squad: sq.id, ids }));
