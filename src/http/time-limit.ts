class TooLong extends Error {}

/** The caller does not wait for it after that, even if it still runs. */
export async function inTime<Result>(
  seconds: number,
  work: () => Promise<Result>,
): Promise<Result> {
  const { promise, reject } = Promise.withResolvers<never>();
  const limit = setTimeout(
    () => reject(new TooLong(`The request took more than ${seconds} seconds.`)),
    seconds * 1_000,
  );

  try {
    return await Promise.race([work(), promise]);
  } finally {
    clearTimeout(limit);
  }
}
