// ============================================
// usePayment Hook — Payment Lifecycle Manager
// ============================================

import { useState, useRef, useCallback } from 'react';
import {
  initiatePayment,
  checkPaymentStatus,
  PaymentResponse,
  InitiatePaymentRequest,
} from '../api/payments';

export type PaymentStage =
  | 'select-provider'
  | 'enter-details'
  | 'confirm'
  | 'processing'
  | 'success'
  | 'failed';

export type Provider = 'mtn' | 'airtel' | 'zamtel';

export interface PaymentState {
  stage: PaymentStage;
  provider: Provider | null;
  amount: string;
  phoneNumber: string;
  reference: string;
  transactionId: string | null;
  transaction: PaymentResponse | null;
  error: string | null;
  isLoading: boolean;
}

const INITIAL_STATE: PaymentState = {
  stage: 'select-provider',
  provider: null,
  amount: '',
  phoneNumber: '',
  reference: '',
  transactionId: null,
  transaction: null,
  error: null,
  isLoading: false,
};

// Reference of a payment whose outcome is not known yet. Until it is, every
// submit without a typed reference reuses it, so the customer cannot be charged
// twice. Kept in sessionStorage so that reloading the page does not lose it.
const UNRESOLVED_KEY = 'zampay-unresolved-reference';

function setUnresolvedReference(reference: string | null) {
  if (reference) sessionStorage.setItem(UNRESOLVED_KEY, reference);
  else sessionStorage.removeItem(UNRESOLVED_KEY);
}

export function usePayment() {
  const [state, setState] = useState<PaymentState>(INITIAL_STATE);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollCountRef = useRef(0);

  const update = useCallback((partial: Partial<PaymentState>) => {
    setState((prev) => ({ ...prev, ...partial }));
  }, []);

  const selectProvider = useCallback((provider: Provider) => {
    update({ provider, stage: 'enter-details', error: null });
  }, [update]);

  const setDetails = useCallback((details: { amount: string; phoneNumber: string; reference: string }) => {
    update({ ...details });
  }, [update]);

  const goToConfirm = useCallback(() => {
    update({ stage: 'confirm', error: null });
  }, [update]);

  const goBack = useCallback(() => {
    setState((prev) => {
      switch (prev.stage) {
        case 'enter-details':
          return { ...prev, stage: 'select-provider', provider: null, error: null };
        case 'confirm':
          return { ...prev, stage: 'enter-details', error: null };
        case 'failed':
          return { ...prev, stage: 'enter-details', error: null };
        default:
          return prev;
      }
    });
  }, []);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    pollCountRef.current = 0;
  }, []);

  const startPolling = useCallback((txId: string) => {
    stopPolling();
    pollCountRef.current = 0;

    pollingRef.current = setInterval(async () => {
      pollCountRef.current += 1;

      // Stop after 100 polls (~5 minutes at 3s intervals)
      if (pollCountRef.current > 100) {
        stopPolling();
        update({
          stage: 'failed',
          error:
            'We could not confirm this payment yet. Trying again with the same details checks it and will not charge you twice.',
          isLoading: false,
        });
        return;
      }

      try {
        const result = await checkPaymentStatus(txId);
        if (result.success && result.data) {
          const { status } = result.data;
          if (status === 'SUCCESSFUL') {
            stopPolling();
            setUnresolvedReference(null);
            update({
              stage: 'success',
              transaction: result.data,
              isLoading: false,
            });
          } else if (status === 'FAILED' || status === 'CANCELLED' || status === 'TIMEOUT') {
            stopPolling();
            setUnresolvedReference(null);
            update({
              stage: 'failed',
              transaction: result.data,
              error: result.data.errorMessage || 'Payment was declined',
              isLoading: false,
            });
          }
          // PENDING — keep polling
        }
      } catch {
        // Network error — keep polling, don't fail
      }
    }, 3000);
  }, [stopPolling, update]);

  const submitPayment = useCallback(async () => {
    if (!state.provider) return;

    update({ stage: 'processing', isLoading: true, error: null });

    try {
      const unresolved = sessionStorage.getItem(UNRESOLVED_KEY);
      const externalId =
        state.reference ||
        unresolved ||
        `ZP-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      setUnresolvedReference(externalId);

      const request: InitiatePaymentRequest = {
        provider: state.provider,
        amount: parseFloat(state.amount),
        phoneNumber: state.phoneNumber,
        externalId,
        payerMessage: `Payment of K${state.amount}`,
      };

      const result = await initiatePayment(request);

      if (result.success && result.data) {
        update({
          transactionId: result.data.transactionId,
          transaction: result.data,
        });
        startPolling(result.data.transactionId);
      } else {
        // This attempt charged nothing, so only an earlier payment can be unresolved.
        if (result.error?.code === 'DUPLICATE_REFERENCE') setUnresolvedReference(unresolved);
        update({
          stage: 'failed',
          error: result.error?.message || 'Failed to initiate payment',
          isLoading: false,
        });
      }
    } catch (err: any) {
      update({
        stage: 'failed',
        error: err.message || 'Network error. Please try again.',
        isLoading: false,
      });
    }
  }, [state.provider, state.amount, state.phoneNumber, state.reference, update, startPolling]);

  const reset = useCallback(() => {
    stopPolling();
    setState(INITIAL_STATE);
  }, [stopPolling]);

  return {
    state,
    selectProvider,
    setDetails,
    goToConfirm,
    goBack,
    submitPayment,
    reset,
  };
}
