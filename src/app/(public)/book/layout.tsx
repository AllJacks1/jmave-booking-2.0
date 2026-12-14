import { Albert_Sans } from "next/font/google";

// The company website's typeface (jmavecars.com), only on the public pages.
const albert = Albert_Sans({ variable: "--font-albert", subsets: ["latin"], weight: ["400", "500", "600", "700"] });

/** Public booking pages wear the website's look: see `.jm-site` in globals.css. */
export default function BookLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${albert.variable} jm-site min-h-svh`}>{children}</div>;
}
