/**
 * Returns a Fisher-Yates shuffle of the input items. The function never
 * mutates the input and keeps each item intact, so a correct-option flag
 * stays with its option text. With two or more items, the result order
 * always differs from the input order.
 */
export function shuffleItems<T>(
  items: readonly T[],
  random: () => number = Math.random,
): T[] {
  const result = [...items];
  if (result.length < 2) return result;

  const original = [...result];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }

  if (result.every((item, index) => item === original[index])) {
    [result[0], result[1]] = [result[1]!, result[0]!];
  }

  return result;
}
