/**
 * A business rule refuses what is asked: the API answers 409 with the message. A rule throws it without knowing HTTP:
 * `throw new RefusedError('The order is already cancelled.')`.
 */
export class RefusedError extends Error {
  override readonly name: string = 'RefusedError';
}

/** What a business rule needs does not exist: the API answers 404 with the message. */
export class NotFoundError extends Error {
  override readonly name: string = 'NotFoundError';
}
