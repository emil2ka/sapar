import { describe, expect, it } from "vitest";
import { almatyNow, phaseAt } from "@/components/scene/phase";

const at = (h: number, m = 0) => h * 60 + m;

describe("scene phase", () => {
  it("follows the sun on the jury's day", () => {
    expect(phaseAt("2026-12-06", at(5))).toBe("night");
    expect(phaseAt("2026-12-06", at(7, 20))).toBe("dawn");
    expect(phaseAt("2026-12-06", at(12))).toBe("day");
    expect(phaseAt("2026-12-06", at(16, 10))).toBe("dusk");
    expect(phaseAt("2026-12-06", at(18))).toBe("night");
  });

  it("is still day at 18:00 in summer", () => {
    expect(phaseAt("2026-06-21", at(18))).toBe("day");
  });

  it("reads the Almaty clock on any device", () => {
    expect(almatyNow(Date.parse("2026-12-05T20:30:00Z"))).toEqual({ date: "2026-12-06", minute: 90 });
  });
});
