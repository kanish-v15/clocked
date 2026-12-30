"use client";

import type { Card } from "./logic";

// Draws a post's stat card as a 1080 x 1920 picture for an Instagram story. Only the card goes out, never a photo.
const BG: Record<Card["style"], [string, string, string]> = {
  blue: ["#4a64ff", "#2442ff", "#1631c9"],
  sun: ["#ffe57a", "#ffd23f", "#ffbf1f"],
  ink: ["#23283d", "#0d0f1a", "#0d0f1a"],
  flare: ["#ffd23f", "#ff8a3d", "#ff3d6e"],
};

function fontVar(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export async function storyImage(card: Card, site: string): Promise<Blob> {
  await document.fonts.ready;
  const W = 1080, H = 1920;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d")!;
  const [a, b, c] = BG[card.style] ?? BG.blue;
  const grad = card.style === "flare" ? g.createLinearGradient(0, 0, W, H) : g.createRadialGradient(W * 0.9, 0, 0, W * 0.9, 0, H * 1.1);
  grad.addColorStop(0, a); grad.addColorStop(0.5, b); grad.addColorStop(1, c);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const dark = card.style === "sun" || card.style === "flare";
  const ink = dark ? "#0d0f1a" : "#ffffff";
  g.strokeStyle = dark ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.06)";
  g.lineWidth = 2;
  for (let x = 0; x <= W; x += 60) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y <= H; y += 60) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }

  const anton = fontVar("--anton", "Impact");
  const mono = fontVar("--mono", "monospace");
  const led = fontVar("--led-font", "monospace");
  const body = fontVar("--body", "system-ui");
  g.fillStyle = ink;
  g.font = `600 38px ${mono}`;
  g.textBaseline = "top";
  g.fillText(card.label.toUpperCase(), 80, 120);
  const rw = g.measureText(card.right.toUpperCase()).width;
  g.fillText(card.right.toUpperCase(), W - 80 - rw, 120);

  const size = card.big.length >= 5 ? 300 : card.big.length >= 4 ? 380 : 520;
  g.font = `${size}px ${anton}`;
  g.textBaseline = "alphabetic";
  g.fillText(card.big, 70, 1000);
  g.font = `110px ${anton}`;
  wrap(g, card.what.toUpperCase(), 80, 1130, W - 160, 104);

  g.fillStyle = dark ? "#0d0f1a" : "rgba(0,0,0,0.32)";
  g.font = `44px ${led}`;
  const lw = g.measureText(card.led).width;
  round(g, 80, 1440, lw + 56, 84, 24); g.fill();
  g.fillStyle = "#ffd23f"; g.textBaseline = "middle";
  g.fillText(card.led, 108, 1484);

  g.save();
  g.translate(W - 300, 1300); g.rotate(-0.16);
  g.strokeStyle = ink; g.lineWidth = 8; g.fillStyle = ink;
  g.font = `600 48px ${mono}`;
  const sw = g.measureText(card.stamp).width;
  round(g, -20, -44, sw + 40, 88, 18); g.stroke();
  g.fillText(card.stamp, 0, 2);
  g.restore();

  g.fillStyle = "#ffffff";
  round(g, 80, H - 230, W - 160, 120, 30); g.fill();
  g.fillStyle = "#0d0f1a"; g.font = `800 42px ${body}`; g.textAlign = "center";
  g.fillText(site.includes("/j/") ? `Join my squad · ${site}` : `Clocked · ${site}`, W / 2, H - 170);
  return new Promise((ok, no) => cv.toBlob(bl => (bl ? ok(bl) : no(new Error("no image"))), "image/png"));
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number) {
  const words = text.split(" ");
  let line = "";
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > max && line) { g.fillText(line, x, y); line = w; y += lh; }
    else line = t;
  }
  if (line) g.fillText(line, x, y);
}

function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Opens the phone's share sheet with the picture, or downloads it where sharing files isn't possible. */
export async function shareCard(card: Card, join?: string): Promise<"shared" | "saved" | "cancelled"> {
  const site = join ? join.replace(/^https?:\/\//, "") : location.host;
  const blob = await storyImage(card, site);
  const file = new File([blob], "clocked-story.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return "shared"; } catch { return "cancelled"; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "clocked-story.png"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return "saved";
}

/** Shrinks a photo to at most 1080 px and about 100 KB. Redrawing it on a canvas also drops the location the camera stored in it. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1080 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  cv.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  for (const q of [0.82, 0.7, 0.58, 0.46]) {
    const blob = await new Promise<Blob | null>(ok => cv.toBlob(ok, "image/jpeg", q));
    if (blob && (blob.size <= 120_000 || q === 0.46)) return blob;
  }
  throw new Error("Couldn't read that photo.");
}
