import type { BrowserContext, Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { randomUUID } from "node:crypto";
import { generateToken, hashToken, tokenPrefix } from "@/lib/agent-token";
import { createMember, serviceClient } from "../integration/users";

export const PRIVATE_NAME = "private-account";

/** Rows of the page on screen: Next keeps the pages you leave in the document, hidden. */
export const rows = (page: Page) => page.locator("tbody tr").filter({ visible: true });

/** Errors a visitor would not see: exceptions and requests blocked by the CSP. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/content security policy/i.test(message.text())) errors.push(message.text());
  });
  return errors;
}

export const event = (secondsAgo: number, overrides: Record<string, unknown> = {}) => ({
  event_id: randomUUID(),
  ts: new Date(Date.now() - secondsAgo * 1000).toISOString(),
  source: "auth",
  category: "login",
  severity: "low",
  action: "login_attempt",
  outcome: "failure",
  src_ip: "203.0.113.60",
  user_name: PRIVATE_NAME,
  ...overrides,
});

/** A private account signed in in this browser, with an agent that sent these events. */
export async function signInPrivate(context: BrowserContext, baseURL: string, events: object[]) {
  const service = serviceClient();
  const { id, email, password } = await createMember();
  const token = generateToken();
  const agent = await service
    .from("agents")
    .insert({ owner_id: id, name: "e2e", token_hash: hashToken(token), token_prefix: tokenPrefix(token) })
    .select("id")
    .single();
  if (agent.error) throw new Error(agent.error.message);
  for (let i = 0; i < events.length; i += 100) {
    const batch = events.slice(i, i + 100);
    const { error } = await service.rpc("ingest_events", { p_agent_id: agent.data.id, p_events: batch });
    if (error) throw new Error(error.message);
  }

  // Signs in as the application would, and hands its cookies to the browser.
  const cookies = new Map<string, string>();
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
        setAll: (changed) => changed.forEach(({ name, value }) => cookies.set(name, value)),
      },
    },
  );
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
  await context.addCookies([...cookies].map(([name, value]) => ({ name, value, url: baseURL })));
  return { id, email };
}
