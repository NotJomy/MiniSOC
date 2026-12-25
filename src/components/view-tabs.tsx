import Link from "next/link";
import { cn } from "@/lib/utils";

/** Switches a page between its live rows and its history. */
export function ViewTabs({ path, history }: { path: "/events" | "/alerts"; history: boolean }) {
  const tabs = [
    { label: "Live", href: path, active: !history },
    { label: "History", href: `${path}?view=history`, active: history },
  ];
  return (
    <nav aria-label="View" className="mb-5 flex border-b">
      {tabs.map(({ label, href, active }) => (
        <Link
          key={label}
          href={href}
          aria-current={active ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 flex min-h-11 items-center px-3 hover:text-foreground md:min-h-10",
            active ? "border-foreground font-semibold" : "border-transparent text-muted-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
