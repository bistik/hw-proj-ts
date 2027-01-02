import { describe, expect, it } from "vitest";
import { shuffleItems } from "@/lib/shuffle";

describe("shuffleItems", () => {
  it("returns all items in a shuffled order without mutating the input", () => {
    const input = [1, 2, 3, 4];
    const result = shuffleItems(input, () => 0);

    expect(result).toHaveLength(input.length);
    expect([...result].sort()).toEqual([...input].sort());
    expect(input).toEqual([1, 2, 3, 4]);
  });

  it("guarantees a different order for two or more items", () => {
    const input = [1, 2, 3];

    // 0.999 keeps every item in place during Fisher-Yates; the helper
    // must fall back to a swap so the caller can see a change.
    const result = shuffleItems(input, () => 0.999);

    expect(result).not.toEqual(input);
    expect([...result].sort()).toEqual([...input].sort());
  });

  it("keeps each option object intact, including its correct flag", () => {
    const options = [
      { optionText: "One", isCorrect: false },
      { optionText: "Two", isCorrect: true },
      { optionText: "Three", isCorrect: false },
    ];

    const result = shuffleItems(options, () => 0.999);

    expect(result.find((option) => option.optionText === "Two")).toBe(
      options[1],
    );
    expect(result.filter((option) => option.isCorrect)).toEqual([
      { optionText: "Two", isCorrect: true },
    ]);
  });

  it("returns a copy unchanged for zero or one item", () => {
    const single = [{ optionText: "Only", isCorrect: true }];
    const result = shuffleItems(single, () => 0);

    expect(result).toEqual(single);
    expect(result).not.toBe(single);
    expect(shuffleItems([], () => 0)).toEqual([]);
  });
});
