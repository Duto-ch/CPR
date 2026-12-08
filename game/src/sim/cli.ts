// npm run sim -- [runs] [seed]   (same table as design/balance_sim.py)
import { NAIVE, SKILLED } from './bot.ts';
import { simulate } from './simulate.ts';

const runs = Number(process.argv[2] ?? 1000);
const seed = Number(process.argv[3] ?? 1);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(6);
const modes = [
  ['skilled, no grading', { ...SKILLED, grading: false }, false],
  ['skilled, tutorial run', SKILLED, false],
  ['skilled, after unlock', SKILLED, true],
  ['naive (sell all)', NAIVE, false],
] as const;

console.log(`${runs} runs, seed ${seed}`);
console.log('mode                    clear  mean   >=7   >=10   >=13   >=16   >=19   >=22');
for (const [label, o, unlocked] of modes) {
  const r = simulate(o, runs, seed, unlocked);
  const cols = [7, 10, 13, 16, 19, 22].map((s) => pct(r.reached[s]!)).join(' ');
  console.log(`${label.padEnd(22)} ${pct(r.clearRate)} ${r.meanStage.toFixed(2).padStart(5)} ${cols}`);
}
