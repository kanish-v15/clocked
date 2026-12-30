"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { I } from "@/lib/icons";
import { Avatar } from "./ui";

const svg = (s: string) => <span dangerouslySetInnerHTML={{ __html: s }} />;

export default function TabBar({ name, color }: { name: string; color: string }) {
  const path = usePathname();
  const tab = (href: string, label: string, icon: React.ReactNode) => (
    <Link href={href} aria-label={label} aria-current={path === href ? "page" : undefined}>
      {icon}
      <span className="lbl">{label}</span>
    </Link>
  );
  return (
    <nav className="tabs" aria-label="App">
      <span className="wmside">Clocked</span>
      {tab("/home", "Home", svg(path === "/home" ? I.homeF : I.home))}
      {tab("/crews", "Crews", svg(I.explore))}
      {tab("/clock", "Clock in", <span className="plus" dangerouslySetInnerHTML={{ __html: I.plus }} />)}
      {tab("/board", "Board", svg(I.board))}
      {tab("/profile", "Profile", <Avatar name={name} color={color} className="tav" />)}
      <span className="tabfoot">Logging is quickest on your phone. Open clocked.kanishv.in there and add it to your Home Screen.</span>
    </nav>
  );
}
