/**
 * The merchant reused an externalId for a payment with different details.
 */
export class DuplicateReferenceError extends Error {
  constructor(externalId: string) {
    super(
      `Reference "${externalId}" has already been used for a payment with different details. Use a new reference for a new payment.`
    );
    this.name = 'DuplicateReferenceError';
  }
}

/**
 * A payment link that cannot be used, for a reason the caller can be told.
 */
export class CheckoutError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus: number
  ) {
    super(message);
    this.name = 'CheckoutError';
  }
}
