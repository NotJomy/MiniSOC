import Link from "next/link";
import { cn } from "@/lib/utils";

/** Switches a page between its live rows and its history. */
export function ViewTabs({ path, history }: { path: "/events" | "/alerts"; history: boolean }) {
  const tabs = [
    { label: "Live", href: path, active: !history },
    { label: "History", href: `${path}?view=history`, active: history },
  ];
  return (
    <nav aria-label="View" className="mb-4 flex border-b">
      {tabs.map(({ label, href, active }) => (
        <Link
          key={label}
          href={href}
          aria-current={active ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 text-sm hover:bg-accent",
            active ? "border-foreground font-medium" : "border-transparent text-muted-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
