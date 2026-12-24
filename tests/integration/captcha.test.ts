// What Supabase enforces with CAPTCHA protection on. Opt-in, because every other integration test
// needs it off. In the test project: enable Turnstile with Cloudflare's public always-pass test
// secret (docs/DEPLOYMENT.md), run with TEST_CAPTCHA=1, and disable it again.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { deleteUsers, enabled, publicClient, serviceClient } from "./users";

const captchaToken = "XXXX.DUMMY.TOKEN.XXXX"; // the only one the test secret accepts

describe.skipIf(!enabled || process.env.TEST_CAPTCHA !== "1")("CAPTCHA enforcement (real Supabase)", () => {
  const ids: (string | undefined)[] = [];
  afterAll(() => deleteUsers(...ids), 30_000);

  it("demo sessions need a token; refreshing them does not", async () => {
    const client = publicClient();
    const refused = await client.auth.signInAnonymously();
    ids.push(refused.data.user?.id);
    expect(refused.error?.code).toBe("captcha_failed");

    const accepted = await client.auth.signInAnonymously({ options: { captchaToken } });
    ids.push(accepted.data.user?.id);
    expect(accepted.error).toBeNull();
    expect((await client.auth.refreshSession()).error).toBeNull();
  });

  it("magic links and passwords need a token too; the admin API does not", async () => {
    const email = `test-${randomUUID()}@example.com`;
    const password = randomBytes(24).toString("hex");
    const created = await serviceClient().auth.admin.createUser({ email, password, email_confirm: true });
    ids.push(created.data.user?.id);
    expect(created.error).toBeNull();

    const client = publicClient();
    // Unknown address: no email is sent in any case.
    const link = (token?: string) =>
      client.auth.signInWithOtp({
        email: `nobody-${randomUUID()}@example.com`,
        options: { shouldCreateUser: false, captchaToken: token },
      });
    expect((await link()).error?.code).toBe("captcha_failed");
    expect((await link(captchaToken)).error?.code).toBe("otp_disabled");

    expect((await client.auth.signInWithPassword({ email, password })).error?.code).toBe("captcha_failed");
    const signedIn = await client.auth.signInWithPassword({ email, password, options: { captchaToken } });
    expect(signedIn.error).toBeNull();
  });
});
