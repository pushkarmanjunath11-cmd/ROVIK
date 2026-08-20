import { activeSubscriptionForUser, planCatalogue } from "@apexlab/db";
import { formatRelativeTime } from "@apexlab/telemetry-core";
import type { Metadata } from "next";

import { ManageSubscriptionButton, UpgradeButton } from "@/components/app/BillingActions";
import { EmptyState } from "@/components/ui/feedback";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge } from "@/components/ui/primitives";
import { isStripeConfigured } from "@/lib/billing/stripe";
import { requireUser } from "@/lib/auth/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Subscription" };
export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const user = await requireUser();
  const [plans, subscription] = await Promise.all([
    planCatalogue().catch(() => null),
    activeSubscriptionForUser(user.id).catch(() => null),
  ]);
  const currentPlanId = user.entitlements?.planId ?? "free";

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <header className="pb-2">
        <p className="eyebrow">Settings</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-50">Subscription</h1>
      </header>

      {!isStripeConfigured() ? (
        <Panel>
          <EmptyState
            title="Billing is not configured on this deployment"
            body="No Stripe key is set, so plans exist in the catalogue but cannot be purchased here. This affects every account, not just yours — see /setup for what an operator needs to add."
          />
        </Panel>
      ) : null}

      {subscription ? (
        <Panel>
          <PanelHeader
            eyebrow="Current"
            title={`${currentPlanId.charAt(0).toUpperCase()}${currentPlanId.slice(1)} plan`}
            action={<Badge tone={subscription.status === "active" ? "good" : "warn"}>{subscription.status}</Badge>}
          />
          <PanelBody className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-ink-400">
              {subscription.cancel_at_period_end
                ? `Cancels ${subscription.current_period_end ? formatRelativeTime(subscription.current_period_end) : "at period end"}.`
                : subscription.current_period_end
                  ? `Renews ${formatRelativeTime(subscription.current_period_end)}.`
                  : null}
            </p>
            {isStripeConfigured() ? <ManageSubscriptionButton /> : null}
          </PanelBody>
        </Panel>
      ) : null}

      <Panel>
        <PanelHeader eyebrow="Plans" title="Every price comes from the plan catalogue" />
        <PanelBody className="p-0">
          {plans === null ? (
            <EmptyState title="Plan catalogue unavailable" body="This deployment has no database configured." />
          ) : (
            <div className="grid gap-px bg-[var(--hairline)] sm:grid-cols-3">
              {plans.map((plan) => {
                const price = plan.prices.find((p) => p.interval === "month") ?? plan.prices[0] ?? null;
                const isCurrent = plan.id === currentPlanId;
                return (
                  <div key={plan.id} className={cn("space-y-3 bg-graphite-900 p-5", isCurrent && "bg-graphite-850")}>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink-50">{plan.name}</h3>
                      {isCurrent ? <Badge tone="accent">Current</Badge> : null}
                    </div>
                    {plan.tagline ? <p className="text-xs text-ink-500">{plan.tagline}</p> : null}
                    <p className="tnum text-2xl font-semibold text-ink-50">
                      {price ? formatPrice(price.unitAmount, price.currency) : "Free"}
                      {price ? <span className="text-sm font-normal text-ink-500">/{price.interval}</span> : null}
                    </p>
                    {!isCurrent && price && isStripeConfigured() ? (
                      <UpgradeButton priceId={price.id} label={`Upgrade to ${plan.name}`} />
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </PanelBody>
      </Panel>
    </div>
  );
}

function formatPrice(unitAmount: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(
    unitAmount / 100,
  );
}
