import { describe, expect, it } from "vitest";
import { numberInWords, pesosInWords } from "./words";

describe("pesosInWords", () => {
  it.each([
    [6_800_000, "Sixty-Eight Thousand Pesos Only"],
    [158_050, "One Thousand Five Hundred Eighty Pesos and 50/100 Only"],
    [100, "One Peso Only"],
    [0, "Zero Pesos Only"],
    [1_000_000_00, "One Million Pesos Only"],
    [12_345_678_9, "One Million Two Hundred Thirty-Four Thousand Five Hundred Sixty-Seven Pesos and 89/100 Only"],
    [720_000, "Seven Thousand Two Hundred Pesos Only"],
    [1_101_100, "Eleven Thousand Eleven Pesos Only"],
  ])("%i → %s", (c, words) => {
    expect(pesosInWords(c)).toBe(words);
  });

  it("rejects fractions in numberInWords", () => {
    expect(() => numberInWords(1.5)).toThrow();
  });
});
