"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import type { z } from "zod";
import { Button, buttonVariants } from "@/components/ui/button";
import { historyQuery } from "@/lib/history";

type FilterFormProps = {
  path: "/events" | "/alerts";
  schema: z.ZodObject;
  /** Shown when the values do not match the schema. */
  invalidMessage: string;
  children: ReactNode;
};

/** Applies the filters by putting them in the URL. Field names are the keys of the schema. */
export function FilterForm({ path, schema, invalidMessage, children }: FilterFormProps) {
  const router = useRouter();
  const [invalid, setInvalid] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(
      [...new FormData(event.currentTarget)]
        .map(([name, value]) => [name, String(value).trim()])
        .filter(([, value]) => value !== ""),
    );
    const valid = schema.safeParse(values).success;
    setInvalid(!valid);
    if (valid) router.push(`${path}?${historyQuery(values)}`);
  }

  return (
    <form
      onSubmit={submit}
      onReset={() => setInvalid(false)}
      className="mb-5 grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap"
    >
      {children}
      <Button type="submit" size="lg" className="max-md:h-11">Apply</Button>
      {/* Without applied filters the link leads to the same page: discard what was typed too. */}
      <Link
        href={`${path}?view=history`}
        onClick={(event) => event.currentTarget.closest("form")?.reset()}
        className={buttonVariants({ variant: "ghost", size: "lg", className: "max-md:h-11" })}
      >
        Clear
      </Link>
      {invalid ? (
        <p role="alert" className="w-full text-destructive max-sm:col-span-2">
          {invalidMessage}
        </p>
      ) : null}
    </form>
  );
}
