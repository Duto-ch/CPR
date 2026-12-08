import cardsJson from '../data/cards.json' with { type: 'json' };
import charactersJson from '../data/characters.json' with { type: 'json' };
import combosJson from '../data/combos.json' with { type: 'json' };
import goodsJson from '../data/goods.json' with { type: 'json' };
import packsJson from '../data/packs.json' with { type: 'json' };
import economyJson from '../data/economy.json' with { type: 'json' };
import gradingJson from '../data/grading.json' with { type: 'json' };
import raritiesJson from '../data/rarities.json' with { type: 'json' };
import type {
  Card, CardId, CardsFile, CharactersFile, Character, Combo, CombosFile, EconomyFile, Goods, GoodsFile,
  GradingFile, PacksFile, Rarity, RarityDef, RaritiesFile, SlotReq, Unit,
} from '../data/schema.ts';

export const RARITIES: readonly Rarity[] = ['C', 'U', 'R', 'RR', 'SR', 'SSR', 'UR', 'GR'];
export const ATTRS = ['RED', 'GREEN', 'BLUE'] as const;

export interface GameData {
  cards: Card[];
  card: Map<CardId, Card>;
  byRarity: Record<Rarity, Card[]>;
  characters: Character[];
  units: Unit[];
  combos: Combo[];
  goods: Goods[];
  packs: PacksFile;
  economy: EconomyFile;
  grading: GradingFile;
  rarities: RarityDef[];
}

// JSON imports widen string literals, so the files are cast here; scripts/check-data.mjs type-checks them for real.
export function loadGameData(): GameData {
  const cards = (cardsJson as CardsFile).cards;
  const byRarity = Object.fromEntries(RARITIES.map((r) => [r, cards.filter((c) => c.rarity === r)])) as Record<Rarity, Card[]>;
  const chars = charactersJson as CharactersFile;
  return {
    cards,
    card: new Map(cards.map((c) => [c.id, c])),
    byRarity,
    characters: chars.characters,
    units: chars.units,
    combos: (combosJson as CombosFile).combos,
    goods: (goodsJson as GoodsFile).goods,
    packs: packsJson as PacksFile,
    economy: economyJson as EconomyFile,
    grading: gradingJson as GradingFile,
    rarities: (raritiesJson as RaritiesFile).rarities,
  };
}

export function matches(req: SlotReq, card: Card): boolean {
  if ('card' in req) return req.card === card.id;
  if ('char' in req) return req.char === card.char;
  return req.attr === card.attr && req.rarity === card.rarity;
}
