import { isDatabaseConfigured } from "@apexlab/db";
import Link from "next/link";
import type { Metadata } from "next";

import { AuthForm, type OAuthProvider } from "@/components/app/AuthForm";
import { Wordmark } from "@/components/ui/logo";
import { ErrorState } from "@/components/ui/feedback";

export const metadata: Metadata = { title: "Create an account" };
export const dynamic = "force-dynamic";

/**
 * Providers are reported with their configuration state rather than hidden, so an
 * operator can see at a glance which ones still need credentials.
 */
function providers(): OAuthProvider[] {
  return [
    { id: "google", label: "Google", configured: !!process.env.GOOGLE_CLIENT_ID },
    { id: "discord", label: "Discord", configured: !!process.env.DISCORD_CLIENT_ID },
    { id: "apple", label: "Apple", configured: !!process.env.APPLE_CLIENT_ID },
  ];
}

export default function SignupPage() {
  const configured = isDatabaseConfigured();
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-16">
      <Link href="/" className="mb-10 self-start">
        <Wordmark size="lg" />
      </Link>

      <h1 className="text-2xl font-semibold tracking-tight text-ink-50">Create your account</h1>
      <p className="mt-1.5 text-sm text-ink-500">
        Already have one?{" "}
        <Link href="/login" className="text-amber-400 underline-offset-4 hover:underline">
          Sign in
        </Link>
        .
      </p>

      {!configured ? (
        <ErrorState
          className="mt-6"
          what="Accounts are unavailable"
          why="This deployment has no database configured."
          how={
            <>
              See the <Link href="/setup">setup page</Link>. <Link href="/demo">Demo Mode</Link>{" "}
              works without one.
            </>
          }
        />
      ) : (
        <AuthForm mode="signup" providers={providers()} className="mt-8" />
      )}

      <p className="mt-8 text-xs leading-relaxed text-ink-600">
        By creating an account you agree to the <Link href="/legal/terms" className="underline underline-offset-4">terms</Link> and{" "}
        <Link href="/legal/privacy" className="underline underline-offset-4">privacy policy</Link>. Your telemetry is
        private by default and you can export or delete everything at any time.
      </p>
    </main>
  );
}
