"use client";

import { Card } from "@/components/ui/card";
import { tripMessages, type TripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";

/** Plan warnings are codes `code:subject`. Unknown codes are left out rather than guessed at. */
export function warningLines(codes: readonly string[], nameOf: (id: string) => string, t: TripMessages): string[] {
  const subjects = new Map<string, string[]>();
  for (const code of codes) {
    const colon = code.indexOf(":");
    const key = colon === -1 ? code : code.slice(0, colon);
    const subject = colon === -1 ? "" : code.slice(colon + 1);
    const name = subject.split("__").map(nameOf).join(" → ");
    subjects.set(key, [...(subjects.get(key) ?? []), name]);
  }
  const names = (key: string) => subjects.get(key)?.join(", ");
  const lines: string[] = [];
  const closure = names("unverified_closure");
  const leg = names("traveled_leg_unknown");
  const hours = names("opening_hours_unknown");
  if (closure) lines.push(t.warnClosure(closure));
  if (leg) lines.push(t.warnLeg(leg));
  if (hours) lines.push(t.warnHours(hours));
  if (subjects.has("demo_data")) lines.push(t.warnDemo);
  return lines;
}

export function PlanWarnings({ codes, nameOf }: { codes: readonly string[]; nameOf: (id: string) => string }) {
  const t = useMessages(tripMessages);
  const lines = warningLines(codes, nameOf, t);
  if (lines.length === 0) return null;
  return (
    <Card>
      <h2 className="text-lg font-semibold">{t.warningsTitle}</h2>
      <ul className="mt-2 space-y-2 text-sm text-mute">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Card>
  );
}
