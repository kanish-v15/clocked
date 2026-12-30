import type { Card } from "@/lib/logic";

// The stat card: what a post looks like when there's no photo, and what goes to Instagram.
export default function CardMedia({ card, mini }: { card: Card; mini?: boolean }) {
  return (
    <div className={`card-media ${card.style}${mini ? " mini" : ""}`}>
      <div className="cm-grid" />
      <div className="cm-t"><span>{card.label}</span><span>{card.right}</span></div>
      <div>
        <div className={`cm-big ${card.size}`}>{card.big}</div>
        <div className="cm-what">{card.what}</div>
      </div>
      <div className="cm-led">{card.led}</div>
      <div className="cm-stamp">{card.stamp}</div>
    </div>
  );
}
