import type { Metadata } from "next";

// The patient's own page: never indexed by search engines, never shown to anyone without the private link.
export const metadata: Metadata = {
  title: "Your clinic record · Ayush",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return children;
}
