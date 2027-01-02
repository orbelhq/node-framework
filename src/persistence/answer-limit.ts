const MILLISECONDS = 1_000;

/** The database accepted a statement, and never answered. */
export class NoAnswer extends Error {}

/**
 * The database ends a statement itself after 10 seconds. This one is for a
 * database, or a network, that is frozen.
 */
export async function answerWithin<Result>(
  seconds: number,
  answer: Promise<Result>,
): Promise<Result> {
  const { promise: silence, reject } = Promise.withResolvers<never>();
  const limit = setTimeout(
    () => reject(new NoAnswer()),
    seconds * MILLISECONDS,
  );

  try {
    return await Promise.race([answer, silence]);
  } finally {
    clearTimeout(limit);
  }
}
