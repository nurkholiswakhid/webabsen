import { describe, expect, it } from "vitest";
import {
  neutralizeCsvFormula,
  pinSchema,
  reasonSchema,
} from "../../src/web/utils";

describe("frontend form validation", () => {
  it("accepts a valid numeric PIN and rejects anti-patterns", () => {
    expect(pinSchema.safeParse("736214").success).toBe(true);
    expect(pinSchema.safeParse("111111").success).toBe(false);
    expect(pinSchema.safeParse("123456").success).toBe(false);
    expect(pinSchema.safeParse("121212").success).toBe(false);
  });

  it("requires a sufficiently long written reason", () => {
    expect(
      reasonSchema(20).safeParse("Alasan koreksi yang cukup panjang").success,
    ).toBe(true);
    expect(reasonSchema(20).safeParse("Pendek").success).toBe(false);
  });

  it("neutralizes spreadsheet formula prefixes", () => {
    expect(neutralizeCsvFormula("Nama biasa")).toBe("Nama biasa");
    expect(neutralizeCsvFormula("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(neutralizeCsvFormula("@nama")).toBe("'@nama");
  });
});
