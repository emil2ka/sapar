import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createIndexedDb } from "@/lib/idb";
import { demoTrip, expense, runDbContract, T1 } from "../unit/db-contract";

let n = 0;
const fresh = () => createIndexedDb({ name: `sapar-test-${++n}`, indexedDB, IDBKeyRange });

runDbContract("indexeddb (fake-indexeddb)", fresh);

describe("IndexedDB specifics", () => {
  it("persists across reopen (same name)", async () => {
    const name = `sapar-reopen-${++n}`;
    const first = createIndexedDb({ name, indexedDB, IDBKeyRange });
    await first.saveTrip(demoTrip());
    await first.addExpense(expense("e1"), T1);
    await first.setSetting("apiSessionId", "s-1");
    first.close();

    const second = createIndexedDb({ name, indexedDB, IDBKeyRange });
    const trip = await second.getTrip("trip-1");
    expect(trip?.expenses.map((e) => e.id)).toEqual(["e1"]);
    expect(await second.getSetting("apiSessionId")).toBe("s-1");
    expect(second.kind).toBe("indexeddb");
    await second.delete();
  });

  it("a failing transaction leaves no partial write (commitPack)", async () => {
    const db = fresh();
    const { storedPack } = await import("../unit/db-contract");
    await db.commitPack(storedPack("v1"), [{ url: "/a", sha256: "x", data: new ArrayBuffer(3) }]);
    // A non-cloneable value makes the put inside the transaction throw → whole swap rolls back.
    const broken = { ...storedPack("v2"), pack: { ...storedPack("v2").pack, bad: () => 1 } } as never;
    await expect(db.commitPack(broken, [{ url: "/b", sha256: "y", data: new ArrayBuffer(3) }])).rejects.toThrow();
    expect((await db.getPack("almaty"))!.version).toBe("v1");
    expect(await db.getPackAsset("almaty", "/a")).not.toBeNull();
    expect(await db.getPackAsset("almaty", "/b")).toBeNull();
  });
});
