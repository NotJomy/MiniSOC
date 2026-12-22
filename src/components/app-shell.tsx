import { NavLinks } from "@/components/nav-links";
import { SessionMenu } from "@/components/session-menu";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b bg-sidebar p-4 md:w-56 md:border-r md:border-b-0">
        <div className="mb-4 font-mono text-sm font-semibold tracking-tight">MiniSOC</div>
        <NavLinks />
        <div className="mt-4">
          <SessionMenu />
        </div>
      </aside>
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}
