import { describe, expect, it } from 'vitest';
import { NAIVE, SKILLED } from '../src/sim/bot.ts';
import { simulate } from '../src/sim/simulate.ts';

// GDD section 11 gate. Seeded, so the result is fixed; a data or rule change that moves it fails here.
describe('balance gate', () => {
  it('skilled bot using QSA (first run, tutorial at stage 4) clears 12-17%', () => {
    const r = simulate(SKILLED, 2000, 1);
    expect(r.clearRate).toBeGreaterThanOrEqual(0.12);
    expect(r.clearRate).toBeLessThanOrEqual(0.17);
  }, 60_000);

  it('naive bot (sells everything) never reaches stage 13', () => {
    const r = simulate(NAIVE, 1000, 1);
    expect(r.reached[13]).toBe(0);
  }, 60_000);

  it('same seed, same result', () => {
    expect(simulate(SKILLED, 50, 7)).toEqual(simulate(SKILLED, 50, 7));
  });
});
