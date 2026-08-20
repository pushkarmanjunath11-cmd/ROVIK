import { planCatalogue } from "@apexlab/db";
import {
  ArrowRight,
  Cable,
  Crosshair,
  Gauge,
  LineChart,
  Radio,
  Smartphone,
  Trophy,
  Users,
} from "lucide-react";
import Link from "next/link";

import { HeroTelemetry } from "@/components/marketing/HeroTelemetry";
import { MarketingFooter, MarketingNav } from "@/components/marketing/chrome";
import { Badge, Button } from "@/components/ui/primitives";
import { Panel } from "@/components/ui/panel";

export const revalidate = 300;

export default async function LandingPage() {
  const plans = await planCatalogue().catch(() => null);

  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <main id="main">
        <Hero />
        <TrustStrip />
        <HowItWorks />
        <AnalysisSection />
        <EngineerSection />
        <CompeteSection />
        <MobileSection />
        <Pricing plans={plans} />
        <Faq />
        <FinalCta />
      </main>
      <MarketingFooter />
    </div>
  );
}

/* ------------------------------------------------------------------- hero -- */

function Hero() {
  return (
    <section className="bloom relative overflow-hidden">
      <div className="graticule absolute inset-0" aria-hidden />
      <div className="relative mx-auto max-w-7xl px-5 pb-20 pt-16 sm:pt-24 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <Badge tone="accent" className="mb-6">
              F1 25 · F1 24 · F1 23 telemetry
            </Badge>
            <h1 className="text-balance text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.03em] text-ink-50 sm:text-[3.75rem] lg:text-[4.25rem]">
              Turn every lap
              <br />
              into data.
            </h1>
            <p className="mt-6 max-w-xl text-pretty text-lg leading-relaxed text-ink-400">
              Telemetry analytics built for drivers who want to find every tenth. APEXLAB
              records every lap you drive, compares it against your best, and tells you the
              exact corner, the exact metre, and the exact input that cost you the time.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <Link href="/signup">
                  Start analysing <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/demo">Explore the platform</Link>
              </Button>
            </div>
            <p className="mt-4 text-xs text-ink-600">
              No card required. Demo Mode runs on synthetic telemetry — no game needed.
            </p>
          </div>

          <HeroTelemetry />
        </div>
      </div>
    </section>
  );
}

function TrustStrip() {
  const items = [
    { label: "Sampled at", value: "60 Hz" },
    { label: "Resolved every", value: "1 metre" },
    { label: "Channels captured", value: "13" },
    { label: "Corner-level attribution", value: "Every lap" },
  ];
  return (
    <section className="border-y border-[var(--hairline)] bg-graphite-900/40">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-px px-5 lg:grid-cols-4 lg:px-8">
        {items.map((it) => (
          <div key={it.label} className="py-6">
            <p className="eyebrow">{it.label}</p>
            <p className="tnum mt-1 text-xl font-semibold text-ink-50">{it.value}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------- how it works -- */

function HowItWorks() {
  const steps = [
    {
      icon: <Cable className="size-5" />,
      title: "Connect your device",
      body: "Install the APEXLAB Bridge on any PC, Mac or Linux box on your network. Playing on PS5 or Xbox? Point the game's UDP telemetry at that machine — consoles can't run software, but they can send.",
    },
    {
      icon: <Radio className="size-5" />,
      title: "Drive",
      body: "The bridge listens on the telemetry port, fingerprints the game from the packet header, and forwards a normalised stream over an encrypted socket. Your account credentials never touch it.",
    },
    {
      icon: <Crosshair className="size-5" />,
      title: "Find the time",
      body: "Every lap is resampled onto a one-metre grid, so comparing two laps is exact rather than approximate. Corner-by-corner loss, braking points, apex speeds and throttle timing — measured, not estimated.",
    },
  ];

  return (
    <section id="how" className="mx-auto max-w-7xl px-5 py-24 lg:px-8">
      <SectionHeading
        eyebrow="How it works"
        title="Three steps between your game and the answer"
        body="Nothing to configure beyond a port number, and nothing scraped from anyone else's platform. APEXLAB reads the telemetry the game already broadcasts."
      />
      <div className="mt-12 grid gap-4 md:grid-cols-3">
        {steps.map((s, i) => (
          <Panel key={s.title} className="p-6">
            <div className="flex items-center gap-3">
              <span className="grid size-9 place-items-center rounded-lg bg-amber-500/10 text-amber-400">
                {s.icon}
              </span>
              <span className="tnum font-mono text-xs text-ink-600">0{i + 1}</span>
            </div>
            <h3 className="mt-4 text-base font-semibold text-ink-50">{s.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-400">{s.body}</p>
          </Panel>
        ))}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- analysis -- */

function AnalysisSection() {
  return (
    <section id="analysis" className="border-y border-[var(--hairline)] bg-graphite-900/30">
      <div className="mx-auto max-w-7xl px-5 py-24 lg:px-8">
        <SectionHeading
          eyebrow="Lap analysis"
          title="Every channel, one cursor, one metre at a time"
          body="Scrub the lap and the track map, every telemetry channel and every readout move together. Zoom into a single corner and the whole viewer follows."
        />
        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          <FeatureCard
            icon={<LineChart className="size-5" />}
            title="Canvas-rendered telemetry"
            body="Speed, throttle, brake, steering, gear, RPM, DRS and ERS on a shared distance axis. Rendered to canvas with min/max decimation, so a 7 km lap draws as fast as a 3 km one."
          />
          <FeatureCard
            icon={<Gauge className="size-5" />}
            title="Delta against any lap"
            body="A cumulative delta trace at every metre, against your personal best, your ideal lap, or any other lap you've driven. Green where you're gaining, red where you're not."
          />
          <FeatureCard
            icon={<Crosshair className="size-5" />}
            title="Corner-level attribution"
            body="Time loss broken down by corner, with the reason attached: braking point, minimum speed, or throttle timing. Each one carries the measurement it came from."
          />
        </div>

        <Panel className="mt-6 overflow-hidden">
          <div className="grid gap-8 p-8 md:grid-cols-2 md:p-10">
            <div>
              <p className="eyebrow">Sector comparison</p>
              <h3 className="mt-2 text-2xl font-semibold tracking-tight text-ink-50">
                Your lap, your best, your ideal
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-ink-400">
                The ideal lap is built from your own best sectors and your own best corners —
                a bound you have already proven you can reach. APEXLAB shows you what it is
                worth and precisely where it comes from.
              </p>
            </div>
            <div className="rounded-lg border border-[var(--hairline)] bg-graphite-900 p-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[0.6875rem] uppercase tracking-[0.12em] text-ink-600">
                    <th className="pb-3 text-left font-medium">Sector</th>
                    <th className="pb-3 text-right font-medium">You</th>
                    <th className="pb-3 text-right font-medium">Best</th>
                    <th className="pb-3 text-right font-medium">Loss</th>
                  </tr>
                </thead>
                <tbody className="tnum">
                  {[
                    ["S1", "24.765", "24.402", "+0.363"],
                    ["S2", "25.132", "24.810", "+0.322"],
                    ["S3", "22.037", "21.690", "+0.347"],
                  ].map(([s, you, best, loss]) => (
                    <tr key={s} className="border-t border-[var(--hairline)]">
                      <td className="py-2.5 text-ink-400">{s}</td>
                      <td className="py-2.5 text-right text-ink-200">{you}</td>
                      <td className="py-2.5 text-right text-ink-500">{best}</td>
                      <td className="py-2.5 text-right font-medium text-delta-loss">{loss}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-[var(--hairline-strong)]">
                    <td className="py-2.5 font-medium text-ink-300">Ideal</td>
                    <td className="py-2.5 text-right text-ink-500">—</td>
                    <td className="py-2.5 text-right font-semibold text-amber-400">1:10.902</td>
                    <td className="py-2.5 text-right font-medium text-delta-gain">−1.032</td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-3 text-[0.6875rem] text-ink-600">
                Illustrative figures. Your own numbers come from your own laps.
              </p>
            </div>
          </div>
        </Panel>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- engineer -- */

function EngineerSection() {
  const insights = [
    {
      severity: "opportunity" as const,
      headline: "You brake 11 m earlier than your best lap into Turn 9",
      detail: "Braking point 214 m vs 225 m · segment time +0.21 s",
    },
    {
      severity: "opportunity" as const,
      headline: "Your minimum speed is 4.2 km/h lower through Scheivlak",
      detail: "Minimum speed 148.3 vs 152.5 km/h",
    },
    {
      severity: "warning" as const,
      headline: "Excessive throttle while still turning at Hugenholtzbocht",
      detail: "Above 90% throttle with >25% lock below 140 km/h for 38% of the exit",
    },
  ];

  return (
    <section id="engineer" className="mx-auto max-w-7xl px-5 py-24 lg:px-8">
      <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:items-center">
        <div>
          <SectionHeading
            eyebrow="Race engineer"
            title="Advice with the measurement attached"
            body="Every statement APEXLAB makes is computed from your telemetry and carries the numbers it used. If the data can't support a claim, the platform says so instead of guessing."
            align="left"
          />
          <ul className="mt-8 space-y-3 text-sm text-ink-400">
            {[
              "Braking points, apex speeds and throttle reapplication, per corner, per lap.",
              "Confidence reported separately from the finding.",
              "No language model is ever asked to derive a number — only to phrase one.",
            ].map((line) => (
              <li key={line} className="flex gap-3">
                <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-amber-500" />
                {line}
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-3">
          {insights.map((i) => (
            <div
              key={i.headline}
              className="rounded-lg border border-[var(--hairline)] bg-graphite-850 p-4"
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className={`mt-1 size-2 shrink-0 rounded-full ${
                    i.severity === "warning" ? "bg-signal-warn" : "bg-amber-500"
                  }`}
                />
                <div>
                  <p className="text-sm font-medium text-ink-50">{i.headline}</p>
                  <p className="tnum mt-1 font-mono text-[0.6875rem] text-ink-500">{i.detail}</p>
                </div>
              </div>
            </div>
          ))}
          <div className="rounded-lg border border-dashed border-[var(--hairline-strong)] p-4">
            <p className="text-sm text-ink-500">
              Not enough telemetry data to make a reliable recommendation.
            </p>
            <p className="mt-1 text-xs text-ink-600">
              This is what you see when the data is thin. It is a feature, not a failure.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- compete -- */

function CompeteSection() {
  return (
    <section id="compete" className="border-y border-[var(--hairline)] bg-graphite-900/30">
      <div className="mx-auto max-w-7xl px-5 py-24 lg:px-8">
        <SectionHeading
          eyebrow="Compete"
          title="Ranked against people driving the same way you are"
          body="Leaderboards filter by game, circuit, car, platform, input device and assist settings, because a wheel lap with assists off is not the same achievement as a pad lap with them on."
        />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          <FeatureCard
            icon={<Trophy className="size-5" />}
            title="Verified ladders"
            body="Only laps that pass server-side plausibility checks — sector sums, distance continuity, physically possible acceleration — reach a global leaderboard."
          />
          <FeatureCard
            icon={<Users className="size-5" />}
            title="Private leagues"
            body="Create a league, share an invite code, and let results populate themselves from telemetry. Standings, points and driver statistics without a spreadsheet."
          />
          <FeatureCard
            icon={<Gauge className="size-5" />}
            title="Driver score"
            body="Six measured axes — braking, cornering, throttle, consistency, racecraft, pace — each normalised against physics or your own reference, never against a stranger's lap."
          />
        </div>
      </div>
    </section>
  );
}

function MobileSection() {
  return (
    <section className="mx-auto max-w-7xl px-5 py-24 lg:px-8">
      <div className="grid items-center gap-12 lg:grid-cols-2">
        <div>
          <SectionHeading
            eyebrow="Live"
            title="Watch the lap as it happens"
            body="Live session mode streams your current lap, delta and sector times to any device you have open — a second monitor, a tablet on the desk, a phone beside the wheel. You choose who can see it: private, friends, league or public."
            align="left"
          />
          <div className="mt-8 inline-flex items-center gap-2 rounded-lg border border-[var(--hairline)] bg-graphite-850 px-4 py-3">
            <Smartphone className="size-4 text-ink-500" />
            <span className="text-sm text-ink-400">
              Mobile companion app — <span className="text-ink-600">in development</span>
            </span>
          </div>
        </div>
        <Panel className="p-6">
          <p className="eyebrow">Live session</p>
          <div className="mt-4 grid grid-cols-2 gap-5 sm:grid-cols-3">
            {[
              ["Current lap", "1:12.102"],
              ["Best", "1:11.934"],
              ["Delta", "+0.168"],
              ["Sector", "2"],
              ["Speed", "248"],
              ["Throttle", "87%"],
            ].map(([label, value]) => (
              <div key={label}>
                <p className="eyebrow">{label}</p>
                <p
                  className={`tnum mt-1 text-xl font-semibold ${
                    label === "Delta" ? "text-delta-loss" : "text-ink-50"
                  }`}
                >
                  {value}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-[0.6875rem] text-ink-600">
            Illustrative values.
          </p>
        </Panel>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- pricing -- */

function Pricing({
  plans,
}: {
  plans: Awaited<ReturnType<typeof planCatalogue>>;
}) {
  const fallback = [
    {
      id: "free",
      name: "Free",
      tagline: "Record laps and see where you stand.",
      features: [
        "Telemetry recording and lap history",
        "Speed, throttle, brake and gear traces",
        "Personal bests and basic leaderboards",
        "30 days of telemetry retention",
      ],
    },
    {
      id: "pro",
      name: "Pro",
      tagline: "Find the time you already have.",
      features: [
        "Everything in Free",
        "Unlimited telemetry history",
        "Lap comparison and ideal lap",
        "Race engineer insights",
        "Setup analysis and race reports",
      ],
    },
    {
      id: "elite",
      name: "Elite",
      tagline: "A race engineer for every session.",
      features: [
        "Everything in Pro",
        "Advanced race engineer and setup optimiser",
        "League and team analytics",
        "Unlimited cloud storage",
        "Driver benchmarking",
      ],
    },
  ];

  const priced = plans?.length ? plans : null;

  return (
    <section id="pricing" className="border-y border-[var(--hairline)] bg-graphite-900/30">
      <div className="mx-auto max-w-7xl px-5 py-24 lg:px-8">
        <SectionHeading
          eyebrow="Pricing"
          title="Start free. Upgrade when you want the answers."
          body="Every plan records telemetry. The paid tiers are about what APEXLAB does with it."
        />

        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          {fallback.map((plan, i) => {
            const live = priced?.find((p) => p.id === plan.id);
            const price = live?.prices.find((p) => p.interval === "month");
            const featured = plan.id === "pro";
            return (
              <Panel
                key={plan.id}
                className={
                  featured
                    ? "relative border-amber-500/35 bg-graphite-850 p-7 shadow-[0_0_60px_-20px_rgba(233,162,39,0.4)]"
                    : "p-7"
                }
              >
                {featured ? (
                  <Badge tone="accent" className="absolute -top-3 left-7">
                    Most popular
                  </Badge>
                ) : null}
                <h3 className="text-lg font-semibold text-ink-50">{plan.name}</h3>
                <p className="mt-1 text-sm text-ink-500">{plan.tagline}</p>

                <div className="mt-6 flex items-baseline gap-1.5">
                  {price ? (
                    <>
                      <span className="tnum text-3xl font-semibold text-ink-50">
                        {formatMoney(price.unitAmount, price.currency)}
                      </span>
                      <span className="text-sm text-ink-500">/ month</span>
                    </>
                  ) : plan.id === "free" ? (
                    <span className="text-3xl font-semibold text-ink-50">Free</span>
                  ) : (
                    <span className="text-sm text-ink-500">
                      Pricing not yet published
                    </span>
                  )}
                </div>

                <Button
                  asChild
                  className="mt-6 w-full"
                  variant={featured ? "primary" : "outline"}
                >
                  <Link href="/signup">
                    {plan.id === "free" ? "Create an account" : `Choose ${plan.name}`}
                  </Link>
                </Button>

                <ul className="mt-6 space-y-2.5">
                  {plan.features.map((f) => (
                    <li key={f} className="flex gap-2.5 text-sm text-ink-400">
                      <span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-amber-500" />
                      {f}
                    </li>
                  ))}
                </ul>
              </Panel>
            );
          })}
        </div>

        {!priced ? (
          <p className="mt-6 text-center text-xs text-ink-600">
            Prices are held in the plan catalogue, not in the codebase. Once Stripe prices are
            configured they appear here automatically.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

/* -------------------------------------------------------------------- faq -- */

function Faq() {
  const items = [
    {
      q: "Do I need to play on PC?",
      a: "No. F1 titles broadcast telemetry over UDP on every platform. A console can't run our software, but it can send its telemetry to a machine on your network that does — a laptop, a spare desktop, anything that stays on while you race. Settings → Devices walks you through it for your platform.",
    },
    {
      q: "Does the bridge see my account password?",
      a: "Never. You generate an eight-character pairing code in the web app and type it into the bridge once. It's exchanged for a device token scoped to telemetry upload and nothing else, and that token is rotated every time the bridge reconnects. You can revoke a device instantly from Settings.",
    },
    {
      q: "Which games are supported?",
      a: "F1 25, F1 24 and F1 23 today. Support is structured as a per-game adapter, so a new title is a new adapter rather than a rewrite — the storage, analysis and interface are game-agnostic by design.",
    },
    {
      q: "What happens to my telemetry?",
      a: "It's private by default. Laps are stored against your account, live sessions are visible only to you unless you choose otherwise, and you can export everything or delete your account and all of its data at any time.",
    },
    {
      q: "Is the coaching actually based on my data?",
      a: "Yes, and this is the part we're strictest about. A deterministic analyser computes each finding from your telemetry and attaches the measurements. When there isn't enough data to support a claim, APEXLAB tells you that rather than filling the space with generic advice.",
    },
    {
      q: "Can I try it without a game?",
      a: "Demo Mode runs the full platform on synthetic laps generated by our own lap simulator — real physics, real analysis path, clearly labelled as synthetic. It never mixes with recorded telemetry and never appears on a leaderboard.",
    },
  ];

  return (
    <section className="mx-auto max-w-3xl px-5 py-24 lg:px-8">
      <SectionHeading eyebrow="FAQ" title="Questions worth asking" />
      <dl className="mt-10 divide-y divide-[var(--hairline)]">
        {items.map((item) => (
          <div key={item.q} className="py-6">
            <dt className="text-base font-medium text-ink-50">{item.q}</dt>
            <dd className="mt-2 text-sm leading-relaxed text-ink-400 text-pretty">{item.a}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="border-t border-[var(--hairline)]">
      <div className="mx-auto max-w-4xl px-5 py-24 text-center lg:px-8">
        <h2 className="text-balance text-3xl font-semibold tracking-tight text-ink-50 sm:text-4xl">
          The time is already in your laps.
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-pretty text-ink-400">
          Connect your game and find out exactly where it is.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg">
            <Link href="/signup">
              Start analysing <ArrowRight className="size-4" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/demo">Explore the platform</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------- shared -- */

function SectionHeading({
  eyebrow,
  title,
  body,
  align = "center",
}: {
  eyebrow: string;
  title: string;
  body?: string;
  align?: "center" | "left";
}) {
  return (
    <div className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-xl"}>
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="mt-3 text-balance text-3xl font-semibold tracking-tight text-ink-50 sm:text-[2.5rem] sm:leading-[1.1]">
        {title}
      </h2>
      {body ? <p className="mt-4 text-pretty leading-relaxed text-ink-400">{body}</p> : null}
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <Panel className="p-6">
      <span className="grid size-9 place-items-center rounded-lg bg-amber-500/10 text-amber-400">
        {icon}
      </span>
      <h3 className="mt-4 text-base font-semibold text-ink-50">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-ink-400">{body}</p>
    </Panel>
  );
}
