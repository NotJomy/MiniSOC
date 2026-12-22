"use client";

import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { requestMagicLink, type MagicLinkResult } from "@/data/auth";
import { emailSchema } from "@/lib/login";

const messages: Record<MagicLinkResult, string> = {
  sent: "If that address has access, a sign-in link is on its way. Open the latest email in this same browser. If nothing arrives, wait a few minutes before asking again.",
  rate_limited: "Too many requests. Wait a few minutes and try again.",
  failed: "The link could not be sent. Try again later.",
};

export function LoginForm() {
  const invalidLink = useSearchParams().get("link") === "invalid";
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | undefined>(
    invalidLink
      ? {
          text: "That link is invalid, expired or was opened in another browser. Request a new one.",
          error: true,
        }
      : undefined,
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = emailSchema.safeParse(new FormData(event.currentTarget).get("email"));
    if (!email.success) return setMessage({ text: "Enter a valid email address.", error: true });

    setPending(true);
    setMessage(undefined);
    const redirectTo = `${window.location.origin}/auth/callback`;
    const result = await requestMagicLink(email.data, redirectTo).catch(() => "failed" as const);
    setMessage({ text: messages[result], error: result !== "sent" });
    setPending(false);
  }

  return (
    <form onSubmit={submit} className="flex max-w-sm flex-col gap-3">
      <label htmlFor="email" className="text-sm font-medium">
        Email
      </label>
      <input
        id="email"
        name="email"
        type="email"
        autoComplete="email"
        maxLength={254}
        required
        className="h-9 border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Sending…" : "Send sign-in link"}
      </Button>
      {message ? (
        <p
          role={message.error ? "alert" : "status"}
          className={message.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
        >
          {message.text}
        </p>
      ) : null}
    </form>
  );
}
