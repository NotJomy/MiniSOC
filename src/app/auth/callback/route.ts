import { completeLogin } from "@/server/auth/login";

/**
 * Target of the magic link. Destinations are fixed (no `next` parameter: no open redirect), and
 * a link opened in a browser that did not request it fails for lack of the PKCE verifier.
 */
export async function GET(request: Request) {
  const ok = await completeLogin(new URL(request.url).searchParams.get("code"));
  return new Response(null, {
    status: 303,
    headers: { Location: ok ? "/agents" : "/login?link=invalid", "Cache-Control": "no-store" },
  });
}
