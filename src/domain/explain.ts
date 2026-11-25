/**
 * Deterministic explanation of a replan diff (AGENTS.md §9 "Explanation"). Grounded only in the diff
 * and reason codes; never mutates a plan. Pure, so the client can use it offline; the API uses it as
 * the no-AI path.
 */
import type { PlanDiff } from "./contracts";

export type ExplainLocale = "ru" | "kk" | "en";

const RU = {
  poi_closed: (n: string) => `«${n}» закрыто (подтверждено) и исключено из маршрута.`,
  avoided: (n: string) => `«${n}» исключено по вашему выбору.`,
  required_released: (n: string) => `С «${n}» снята пометка обязательной точки.`,
  edge_closed: (n: string) => `Участок дороги ${n} закрыт.`,
  unverified_closure: (n: string) => `Есть неподтверждённое сообщение о закрытии: ${n}. Проверьте на месте.`,
  budget_changed: "Бюджет изменён.",
  old_plan_over_budget: "Прежний план больше не укладывается в бюджет с резервом.",
  spending_above_plan: "Фактические расходы выше запланированных.",
  old_route_unavailable: "Прежний маршрут нельзя пересчитать по текущим данным.",
  no_route_change: "Маршрут не изменился.",
  emergency_route_home: "Обычный маршрут больше не помещается: предложена кратчайшая дорога домой.",
  added: "Добавлено",
  removed: "Убрано",
  reordered: "Изменён порядок или день",
  cost: (d: string) => `Стоимость: ${d} ₸.`,
  costSame: "Стоимость не изменилась.",
  drive: (d: string) => `Время за рулём: ${d} мин.`,
};

const EN: typeof RU = {
  poi_closed: (n) => `"${n}" is closed (confirmed) and was removed from the route.`,
  avoided: (n) => `"${n}" was removed at your request.`,
  required_released: (n) => `"${n}" is no longer a required stop.`,
  edge_closed: (n) => `Road section ${n} is closed.`,
  unverified_closure: (n) => `Unconfirmed closure report: ${n}. Check on site.`,
  budget_changed: "Budget changed.",
  old_plan_over_budget: "The previous plan no longer fits the budget with the reserve.",
  spending_above_plan: "Actual spending is above plan.",
  old_route_unavailable: "The previous route cannot be priced with current data.",
  no_route_change: "The route did not change.",
  emergency_route_home: "No regular plan fits any more: the shortest road home is proposed.",
  added: "Added",
  removed: "Removed",
  reordered: "Order or day changed",
  cost: (d) => `Cost: ${d} KZT.`,
  costSame: "Cost unchanged.",
  drive: (d) => `Driving time: ${d} min.`,
};

/** Kazakh strings are not written yet (P1 localization); Russian is used as the fallback. */
const TEXT: Record<ExplainLocale, typeof RU> = { ru: RU, kk: RU, en: EN };

export function explainDiff(
  diff: PlanDiff,
  reasonCodes: readonly string[],
  names: (id: string) => string,
  locale: ExplainLocale = "ru",
): string {
  const t = TEXT[locale];
  const numberLocale = locale === "en" ? "en-US" : "ru-RU";
  const fmt = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString(numberLocale)}`;
  const edgeName = (edgeId: string) => edgeId.split("__").map(names).join(" → ");
  const lines: string[] = [];

  for (const code of [...new Set([...reasonCodes, ...diff.reasonCodes])].sort()) {
    const colon = code.indexOf(":");
    const key = colon === -1 ? code : code.slice(0, colon);
    const subject = colon === -1 ? undefined : code.slice(colon + 1);
    switch (key) {
      case "poi_closed":
      case "avoided":
      case "required_released":
        if (subject) lines.push(t[key](names(subject)));
        break;
      case "edge_closed":
        if (subject) lines.push(t.edge_closed(edgeName(subject)));
        break;
      case "unverified_closure":
        if (subject) lines.push(t.unverified_closure(subject.includes("__") ? edgeName(subject) : `«${names(subject)}»`));
        break;
      case "budget_changed":
      case "old_plan_over_budget":
      case "spending_above_plan":
      case "old_route_unavailable":
      case "no_route_change":
      case "emergency_route_home":
        lines.push(t[key]);
        break;
      default:
        break; // Unknown codes are ignored rather than guessed at.
    }
  }
  const list = (ids: string[]) => ids.map(names).join(", ");
  if (diff.addedPoiIds.length > 0) lines.push(`${t.added}: ${list(diff.addedPoiIds)}.`);
  if (diff.removedPoiIds.length > 0) lines.push(`${t.removed}: ${list(diff.removedPoiIds)}.`);
  if (diff.reorderedPoiIds.length > 0) lines.push(`${t.reordered}: ${list(diff.reorderedPoiIds)}.`);
  lines.push(diff.costDeltaKzt === 0 ? t.costSame : t.cost(fmt(diff.costDeltaKzt)));
  if (diff.driveDeltaMin !== 0) lines.push(t.drive(fmt(diff.driveDeltaMin)));
  return lines.join(" ");
}
