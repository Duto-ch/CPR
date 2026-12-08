import type { CardId, GradingFile, SaveProfile } from '../data/schema.ts';

/** What carries over between runs (saved to localStorage by the app). */
export class Profile {
  gradingTutorialDone = false;
  collection = new Set<CardId>();
  runsPlayed = 0;
  bestStage = 0;   // most stages cleared in one run
  clears = 0;

  /** QSA opens at stage 4 until the tutorial is done, then from stage 1. */
  gradeUnlockStage(grading: GradingFile): number {
    return this.gradingTutorialDone ? 1 : grading.unlockStage;
  }

  toSave(): SaveProfile {
    return {
      version: 1, gradingTutorialDone: this.gradingTutorialDone, collection: [...this.collection],
      runsPlayed: this.runsPlayed, bestStage: this.bestStage, clears: this.clears,
    };
  }

  static fromSave(s: SaveProfile): Profile {
    const p = new Profile();
    p.gradingTutorialDone = s.gradingTutorialDone;
    p.collection = new Set(s.collection);
    p.runsPlayed = s.runsPlayed;
    p.bestStage = s.bestStage;
    p.clears = s.clears;
    return p;
  }
}
