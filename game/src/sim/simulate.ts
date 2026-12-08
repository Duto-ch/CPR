import { loadGameData, type GameData } from '../domain/data.ts';
import { EventBus } from '../domain/events.ts';
import { Profile } from '../domain/profile.ts';
import { StageController } from '../domain/stageController.ts';
import { playRun, type BotOptions } from './bot.ts';

export interface SimResult {
  runs: number;
  clearRate: number;         // share of runs that pay the final quota
  meanStage: number;         // mean stages cleared
  reached: number[];         // reached[s] = share of runs that cleared at least s stages (s = 0..25)
}

/** Monte Carlo: `runs` fresh runs, run i uses seed `seed + i`. `tutorialDone` = QSA already unlocked from stage 1. */
export function simulate(o: BotOptions, runs: number, seed = 1, tutorialDone = false, data: GameData = loadGameData()): SimResult {
  const last = data.economy.quotas.length;
  const counts = new Array<number>(last + 1).fill(0);
  let total = 0;
  for (let i = 0; i < runs; i++) {
    const profile = new Profile();
    profile.gradingTutorialDone = tutorialDone;
    const bus = new EventBus();
    let cleared = 0;
    bus.on('runEnded', (e) => { cleared = e.stagesCleared; });
    playRun(new StageController(data, profile, bus, seed + i), data, o);
    counts[cleared]!++;
    total += cleared;
  }
  const reached = counts.map((_, s) => counts.slice(s).reduce((a, b) => a + b, 0) / runs);
  return { runs, clearRate: counts[last]! / runs, meanStage: total / runs, reached };
}
