/** The engine never creates randomness itself; callers always supply it. */
export interface RandomSource {
  /** A uniformly distributed integer from 0 to `limit - 1`. */
  int(limit: number): number;
}

export function pick<T>(items: readonly T[], random: RandomSource): T {
  const index = random.int(items.length);
  if (!Number.isInteger(index) || index < 0 || index >= items.length) {
    throw new RangeError(`Random source returned ${index} for limit ${items.length}`);
  }
  return items[index] as T;
}
