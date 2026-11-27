import { describe, expect, it } from "vitest";
import { createDeviceOutbox } from "@/components/report/device-outbox";
import { newDraft } from "@/components/report/report-state";
import { getDb } from "@/lib/idb";

const draft = (id: string) =>
  newDraft({
    id,
    poiId: "charyn",
    text: "Туалет закрыт",
    candidates: [{ type: "toilet", severity: "warning", description: "Туалет закрыт", waitMinutes: null, priceKzt: null }],
    demo: false,
  });

describe("reports on the device", () => {
  it("are there after a restart, in their order, and a replaced id leaves no trace", async () => {
    const before = createDeviceOutbox();
    await Promise.all([before.put(draft("a")), before.put(draft("b")), before.put(draft("c"))]);
    await before.put({ ...draft("a"), text: "Туалет открыт" });
    await before.replace("b", draft("b2"));
    await before.remove("c");

    const after = createDeviceOutbox();
    const rows = await after.list();
    expect(rows.map((row) => [row.id, row.text])).toEqual([
      ["a", "Туалет открыт"],
      ["b2", "Туалет закрыт"],
    ]);
    expect(after.persistent).toBe(true);
  });

  it("drop a row that cannot be read instead of failing the whole list", async () => {
    const db = await getDb();
    await db.setSetting("ui.reportOutbox", [draft("ok"), { id: "broken", state: "lost" }]);
    expect((await createDeviceOutbox().list()).map((row) => row.id)).toEqual(["ok"]);
  });
});
