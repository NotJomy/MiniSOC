import { Suspense } from "react";
import { LoginForm } from "@/components/login-form";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Sign in · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Sign in"
        description="Private monitoring, for the owner of the agents. The demo needs no account."
      />
      <Suspense>
        <LoginForm />
      </Suspense>
    </>
  );
}
