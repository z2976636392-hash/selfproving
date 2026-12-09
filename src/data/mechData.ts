import type { MechCardEntry } from '../types/models';
import mechCardsRaw from './mechCards.json';

export const MECH_CARDS: MechCardEntry[] = mechCardsRaw as MechCardEntry[];

export const MECH_PRINCIPLE_CARDS: MechCardEntry[] = MECH_CARDS.filter(
  (c) => c.book === 'principle',
);

export const MECH_DESIGN_CARDS: MechCardEntry[] = MECH_CARDS.filter(
  (c) => c.book === 'design',
);
