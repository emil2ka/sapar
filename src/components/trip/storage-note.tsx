"use client";

import { Card } from "@/components/ui/card";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";
import { TRIP_STORAGE_PERSISTS } from "./trip-repository";

/** Shown while the repository is the temporary in-memory one. */
export function StorageNote() {
  const t = useMessages(tripMessages);
  if (TRIP_STORAGE_PERSISTS) return null;
  return (
    <Card className="border-warn">
      <p className="font-medium">{t.memoryTitle}</p>
      <p className="mt-1 text-mute">{t.memoryText}</p>
    </Card>
  );
}
