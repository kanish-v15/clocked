import { I, type IconName } from "@/lib/icons";

// The icon strings are fixed constants written in this codebase, never user input.
export function Icon({ name, size }: { name: IconName; size?: "s" | "xs" }) {
  return <span className={`ic ${size ?? ""}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: I[name] }} />;
}

const DARK_BACKGROUNDS = ["#0d0f1a", "#2442ff"];

export function Avatar({ name, color, className }: { name: string; color: string; className?: string }) {
  const fg = DARK_BACKGROUNDS.includes(color.toLowerCase()) ? "#fff" : "#0d0f1a";
  return (
    <span className={`av ${className ?? ""}`} style={{ background: color, color: fg }} aria-hidden="true">
      {(name || "?").trim().charAt(0).toUpperCase()}
    </span>
  );
}

// The day ring. It fills as the person clocks in, and turns into the bright gradient once the day is done.
export function Ring({ pct, name, color }: { pct: number; name: string; color: string }) {
  return (
    <span className={`ring${pct >= 100 ? " full" : ""}`} style={{ ["--p" as string]: Math.max(0, Math.min(100, pct)) }}>
      <Avatar name={name} color={color} />
    </span>
  );
}
