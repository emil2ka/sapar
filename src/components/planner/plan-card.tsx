import { useId, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CountUp } from "@/components/ui/count-up";
import type { Plan, Profile, RegionPack, TripInput } from "@/domain/types";
import { formatDistance, formatDuration, formatKzt } from "@/i18n/format";
import type { PlannerText } from "@/i18n/planner";
import { useLocale } from "@/i18n/use-locale";
import { buildTimeline, groupWarnings, visitCount, type PlanWarning } from "./plan-view";
import { PlanTimeline } from "./plan-timeline";

/** Always listed; transfer and other appear only when the plan has them. */
const MAIN_COSTS = ["fuel", "food", "lodging", "fees"] as const;
const RARE_COSTS = ["transfer", "other"] as const;

type PlanCardProps = {
  t: PlannerText;
  profile: Profile;
  plan: Plan;
  input: TripInput;
  pack: RegionPack;
  nameOf: (poiId: string) => string;
  onChoose: () => void;
  saving: boolean;
  disabled: boolean;
  saveFailed: boolean;
  /** Place in the list: cards arrive one after another. */
  index: number;
};

export function PlanCard({ t, profile, plan, input, pack, nameOf, onChoose, saving, disabled, saveFailed, index }: PlanCardProps) {
  const locale = useLocale();
  const name = t[`profile_${profile}`];
  const warnings = groupWarnings(plan.warnings);

  return (
    <ProfileCard title={name} about={t[`about_${profile}`]} index={index}>
      <div>
        <p className="text-2xl font-semibold tabular-nums">
          <CountUp value={plan.cost.total} format={formatKzt} />
        </p>
        <p className="mt-0.5 text-sm text-mute">
          {t.budgetShare(formatKzt(plan.cost.total + input.reserveKzt), formatKzt(input.budgetKzt))}
        </p>
      </div>

      <dl className="grid grid-cols-3 gap-2 border-y border-line py-3">
        <Fact term={t.distance} value={formatDistance(plan.distanceM, locale)} />
        <Fact term={t.driving} value={<CountUp value={plan.driveMinutes} format={(minutes) => formatDuration(minutes, locale)} />} />
        <Fact term={t.placesCount} value={String(visitCount(plan, pack))} />
      </dl>

      <section>
        <h3 className="font-medium">{t.daysTitle}</h3>
        <div className="mt-3">
          <PlanTimeline
            t={t}
            locale={locale}
            days={buildTimeline(plan, input, pack)}
            startDate={input.startDate}
            nameOf={nameOf}
          />
        </div>
      </section>

      <section>
        <h3 className="font-medium">{t.costTitle}</h3>
        <dl className="mt-2 space-y-1.5">
          {MAIN_COSTS.map((key) => (
            <CostRow key={key} term={t[`cost_${key}`]} amount={plan.cost[key]} />
          ))}
          {RARE_COSTS.filter((key) => plan.cost[key] > 0).map((key) => (
            <CostRow key={key} term={t[`cost_${key}`]} amount={plan.cost[key]} />
          ))}
          <CostRow term={t.costTotal} amount={plan.cost.total} strong />
          <CostRow term={t.costReserve} amount={input.reserveKzt} />
          <CostRow term={t.costLeft} amount={input.budgetKzt - input.reserveKzt - plan.cost.total} />
        </dl>
      </section>

      {warnings.length > 0 ? (
        <section>
          <h3 className="font-medium">{t.warningsTitle}</h3>
          <ul className="mt-2 space-y-1.5 text-sm">
            {warnings.map((warning) => (
              <li
                key={warning.code === "other" ? warning.raw : warning.code}
                className={warning.code === "unverified_closure" ? "text-warn" : "text-mute"}
              >
                {warningText(t, warning, nameOf)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-auto">
        <Button className="w-full" disabled={disabled} aria-label={t.chooseNamed(name)} onClick={onChoose}>
          {saving ? t.saving : t.choose}
        </Button>
        <p role="alert" className="mt-2 text-sm text-danger empty:hidden">
          {saveFailed ? t.saveFailed : null}
        </p>
      </div>
    </ProfileCard>
  );
}

/** Frame shared by a plan and by a profile that has none, so both read as one comparison. */
export function ProfileCard({ title, about, index = 0, children }: { title: string; about: string; index?: number; children: ReactNode }) {
  const titleId = useId();
  return (
    <article aria-labelledby={titleId} className="rise min-w-0" style={{ "--i": index * 3 } as CSSProperties}>
      <Card className="flex h-full flex-col gap-5">
        <header>
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <p className="mt-1 text-sm text-mute">{about}</p>
        </header>
        {children}
      </Card>
    </article>
  );
}

function Fact({ term, value }: { term: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-mute">{term}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function CostRow({ term, amount, strong }: { term: string; amount: number; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between gap-3 border-t border-line pt-1.5 font-medium" : "flex justify-between gap-3"}>
      <dt className={strong ? undefined : "text-mute"}>{term}</dt>
      <dd className="tabular-nums">{formatKzt(amount)}</dd>
    </div>
  );
}

function warningText(t: PlannerText, warning: PlanWarning, nameOf: (poiId: string) => string): string {
  switch (warning.code) {
    case "demo_data":
      return t.warningDemo;
    case "opening_hours_unknown":
      return t.warningHours(warning.poiIds.map(nameOf).join(", "));
    case "unverified_closure":
      return t.warningClosure(
        [
          ...warning.poiIds.map(nameOf),
          ...warning.edges.map((edge) => `${nameOf(edge.from)} → ${nameOf(edge.to)}`),
        ].join(", "),
      );
    case "night_driving":
      return t.warningNight(warning.days);
    case "transfer_estimate":
      return t.warningTransfer(warning.poiIds.map(nameOf).join(", "));
    case "wait_reported":
      return t.warningWait(warning.poiIds.map(nameOf).join(", "));
    case "price_reported":
      return t.warningPrice(warning.poiIds.map(nameOf).join(", "));
    case "over_daily_limit":
      return t.warningOverDay;
    case "over_budget":
      return t.warningOverBudget;
    case "other":
      return t.warningOther(warning.raw);
  }
}
