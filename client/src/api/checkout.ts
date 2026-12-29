// ============================================
// Checkout submission: never charge twice while a payment is unresolved
// ============================================

import {
  checkPaymentStatus,
  initiatePayment,
  InitiatePaymentRequest,
  PaymentResponse,
} from './payments';

export interface CheckoutDetails {
  provider: InitiatePaymentRequest['provider'];
  amount: number;
  phoneNumber: string;
  /** Typed by the customer; may be empty */
  reference: string;
}

/**
 * A payment whose outcome is not known yet. Kept in sessionStorage so that
 * reloading the page does not lose it. transactionId is missing if the server
 * never answered, so the payment may not exist.
 */
export interface UnresolvedPayment {
  request: InitiatePaymentRequest;
  reference: string;
  transactionId?: string;
}

export type CheckoutResult =
  /** Follow this payment until it finishes */
  | { kind: 'started'; payment: PaymentResponse }
  /** Nothing was charged now; the customer has to read this first */
  | { kind: 'notice'; message: string }
  | { kind: 'failed'; message: string };

const UNRESOLVED_KEY = 'zampay-unresolved-payment';
const FINISHED = ['SUCCESSFUL', 'FAILED', 'CANCELLED', 'TIMEOUT'];
// The API refuses these before it creates or charges anything.
const NOT_CHARGED = ['VALIDATION_ERROR', 'UNAUTHORIZED', 'FORBIDDEN', 'DUPLICATE_REFERENCE'];

export const isFinished = (payment: PaymentResponse) => FINISHED.includes(payment.status);

export function loadUnresolved(): UnresolvedPayment | null {
  try {
    return JSON.parse(sessionStorage.getItem(UNRESOLVED_KEY) || 'null');
  } catch {
    return null;
  }
}

export function saveUnresolved(payment: UnresolvedPayment | null) {
  if (payment) sessionStorage.setItem(UNRESOLVED_KEY, JSON.stringify(payment));
  else sessionStorage.removeItem(UNRESOLVED_KEY);
}

const localDigits = (phone: string) => phone.replace(/\D/g, '').slice(-9);

const isSamePayment = (payment: PaymentResponse, details: CheckoutDetails) =>
  payment.provider === details.provider &&
  payment.amount === details.amount &&
  localDigits(payment.phoneNumber) === localDigits(details.phoneNumber);

/** Tell the customer about a payment they made before, instead of charging. */
function alreadyPaid(payment: PaymentResponse): CheckoutResult {
  saveUnresolved(null);
  return {
    kind: 'notice',
    message:
      `Your earlier payment of K${payment.amount.toFixed(2)} (reference ${payment.externalId}) was successful. ` +
      'Nothing more has been charged. To make another payment, continue with a new reference or leave it blank.',
  };
}

export async function submitCheckout(details: CheckoutDetails): Promise<CheckoutResult> {
  let earlier = loadUnresolved();

  // Settle the earlier payment first. Until then nothing new may be charged,
  // even if the customer has typed a different reference.
  if (earlier?.transactionId) {
    const { data, error } = await checkPaymentStatus(earlier.transactionId);
    if (!data && error?.code !== 'NOT_FOUND') {
      return {
        kind: 'failed',
        message: 'We could not check your earlier payment, so nothing new has been charged. Please try again.',
      };
    }
    if (data?.status === 'SUCCESSFUL') return alreadyPaid(data);
    if (data && !isFinished(data)) {
      if (isSamePayment(data, details)) return { kind: 'started', payment: data };
      return {
        kind: 'notice',
        message:
          `Your earlier payment of K${data.amount.toFixed(2)} is still being confirmed, so this one has not been sent. ` +
          'Approve or decline it on your phone, then try again.',
      };
    }
    saveUnresolved(null);
    earlier = null;
  }

  // Reuse the reference of a request the server never answered: if it did
  // arrive, the server returns that payment instead of charging again.
  const request: InitiatePaymentRequest = {
    provider: details.provider,
    amount: details.amount,
    phoneNumber: details.phoneNumber,
    externalId:
      earlier?.request.externalId ||
      details.reference ||
      `ZP-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    payerMessage: `Payment of K${details.amount}`,
  };
  const unresolved: UnresolvedPayment = { request, reference: details.reference };
  saveUnresolved(unresolved);

  const { data: payment, error } = await initiatePayment(request);

  if (!payment) {
    if (error && NOT_CHARGED.includes(error.code)) saveUnresolved(earlier);

    if (error?.code === 'DUPLICATE_REFERENCE' && earlier) {
      // The unanswered request did arrive. Repeating it exactly returns the
      // payment it made, which can then be settled like any other.
      const original = await initiatePayment(earlier.request);
      if (original.data) {
        saveUnresolved({ ...earlier, transactionId: original.data.transactionId });
        return submitCheckout(details);
      }
    }
    return { kind: 'failed', message: error?.message || 'Failed to initiate payment' };
  }

  // A new payment always needs the customer's PIN, so this is an old one.
  if (payment.status === 'SUCCESSFUL') return alreadyPaid(payment);

  saveUnresolved({ ...unresolved, transactionId: payment.transactionId });
  return { kind: 'started', payment };
}
