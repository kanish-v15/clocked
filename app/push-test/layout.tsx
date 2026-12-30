import type { Metadata } from "next";
import "./push-test.css";

// Its own Home Screen entry, so testers who add this page land back on it, not on the app's sign-in.
export const metadata: Metadata = {
  title: "Clocked notification test",
  manifest: "/push-test.webmanifest",
  robots: { index: false, follow: false },
};

export default function PushTestLayout({ children }: { children: React.ReactNode }) {
  return <div className="pt">{children}</div>;
}
