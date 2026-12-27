// In milliseconds, as long as a request waits for a connection to the database.
const patience = 5000;

/**
 * What `work` gives, or an error when `name` did not answer within 5 seconds: a service that hangs holds no request.
 * The work itself goes on, as nothing can stop it.
 */
export async function inTime<T>(work: () => T | Promise<T>, name: string): Promise<T> {
  const { promise: late, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    reject(new DOMException(`${name} did not answer in time.`, 'TimeoutError'));
  }, patience);

  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
  }
}
