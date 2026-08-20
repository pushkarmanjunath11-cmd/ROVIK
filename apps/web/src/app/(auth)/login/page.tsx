import { isDatabaseConfigured } from "@apexlab/db";
import Link from "next/link";
import type { Metadata } from "next";

import { AuthForm } from "@/components/app/AuthForm";
import { Wordmark } from "@/components/ui/logo";
import { ErrorState } from "@/components/ui/feedback";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default function LoginPage() {
  const configured = isDatabaseConfigured();
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-16">
      <Link href="/" className="mb-10 self-start">
        <Wordmark size="lg" />
      </Link>

      <h1 className="text-2xl font-semibold tracking-tight text-ink-50">Sign in</h1>
      <p className="mt-1.5 text-sm text-ink-500">
        New here?{" "}
        <Link href="/signup" className="text-amber-400 underline-offset-4 hover:underline">
          Create an account
        </Link>
        .
      </p>

      {!configured ? (
        <ErrorState
          className="mt-6"
          what="Accounts are unavailable"
          why="This deployment has no database configured, so there is nowhere to store an account."
          how={
            <>
              Set <code>DATABASE_URL</code> and run <code>pnpm db:migrate &amp;&amp; pnpm db:seed</code>.
              Full instructions are on the <Link href="/setup">setup page</Link>. Meanwhile,{" "}
              <Link href="/demo">Demo Mode</Link> works without a database.
            </>
          }
        />
      ) : (
        <AuthForm mode="login" className="mt-8" />
      )}
    </main>
  );
}
