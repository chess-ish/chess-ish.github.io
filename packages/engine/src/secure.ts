import type { RandomSource } from './random.ts';

declare const crypto: { getRandomValues(array: Uint32Array): Uint32Array };

/** Unbiased secure random numbers, in browsers and in the Edge Function. */
export const secureRandom: RandomSource = {
  int(limit) {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError('limit must be at least 1');
    const range = 2 ** 32;
    const cutoff = range - (range % limit);
    const buffer = new Uint32Array(1);
    let value: number;
    do {
      crypto.getRandomValues(buffer);
      value = buffer[0]!;
    } while (value >= cutoff);
    return value % limit;
  },
};
