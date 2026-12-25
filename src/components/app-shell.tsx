import { NavLinks } from "@/components/nav-links";
import { SessionMenu } from "@/components/session-menu";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex flex-col gap-2 bg-sidebar px-4 py-3 md:sticky md:top-0 md:h-screen md:w-52 md:shrink-0 md:gap-7 md:overflow-y-auto md:px-3 md:py-6">
        <div className="text-xl font-bold tracking-tight md:px-3">MiniSOC</div>
        <NavLinks />
        <div className="md:mt-auto md:px-3">
          <SessionMenu />
        </div>
      </aside>
      {/* min-w-0: a wide table scrolls inside its box instead of widening the page. */}
      <main className="min-w-0 flex-1 p-6">{children}</main>
    </div>
  );
}
