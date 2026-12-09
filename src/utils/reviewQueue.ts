import { db } from '../db/database';
import type { Flashcard } from '../types/models';

export interface ReviewCardInput {
  id: string;
  subjectId: string;
  category: string;
  front: string;
  back: string;
  example?: string;
}

/**
 * Adds a studied/weak/starred item to the user's on-demand SRS Review Deck,
 * or brings an existing item back to "due now" when marked forgotten/vague.
 */
export async function enqueueFlashcardForReview(
  input: ReviewCardInput,
  options: { resetDueNow?: boolean } = {},
): Promise<'added' | 'updated'> {
  const now = Date.now();
  const existing = await db.flashcards.get(input.id);

  if (existing) {
    if (options.resetDueNow) {
      await db.flashcards.update(input.id, {
        front: input.front,
        back: input.back,
        category: input.category,
        example: input.example,
        nextReviewAt: now,
      });
    }
    return 'updated';
  }

  const card: Flashcard = {
    id: input.id,
    subjectId: input.subjectId,
    category: input.category,
    front: input.front,
    back: input.back,
    example: input.example,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: now,
    createdAt: now,
  };
  await db.flashcards.put(card);
  return 'added';
}

export async function removeFlashcardFromReview(id: string): Promise<void> {
  await db.flashcards.delete(id);
}
