// ============================================
// usePayment Hook — Payment Lifecycle Manager
// ============================================

import { useState, useRef, useCallback, useEffect } from 'react';
import { checkPaymentStatus, PaymentResponse } from '../api/payments';
import { isFinished, loadUnresolved, saveUnresolved, submitCheckout } from '../api/checkout';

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
          if (isFinished(result.data)) {
            stopPolling();
            saveUnresolved(null);
            const successful = result.data.status === 'SUCCESSFUL';
            update({
              stage: successful ? 'success' : 'failed',
              transaction: result.data,
              error: successful ? null : result.data.errorMessage || 'Payment was declined',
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

  // After a page reload, go back to the payment that was still being confirmed.
  useEffect(() => {
    const unresolved = loadUnresolved();
    if (unresolved?.transactionId) {
      const { provider, amount, phoneNumber } = unresolved.request;
      update({
        stage: 'processing',
        provider,
        amount: String(amount),
        phoneNumber,
        reference: unresolved.reference,
        transactionId: unresolved.transactionId,
        isLoading: true,
      });
      startPolling(unresolved.transactionId);
    }
    return stopPolling;
  }, [startPolling, stopPolling, update]);

  const submitPayment = useCallback(async () => {
    if (!state.provider) return;

    update({ stage: 'processing', isLoading: true, error: null });

    try {
      const result = await submitCheckout({
        provider: state.provider,
        amount: parseFloat(state.amount),
        phoneNumber: state.phoneNumber,
        reference: state.reference,
      });

      if (result.kind === 'started') {
        update({
          transactionId: result.payment.transactionId,
          transaction: result.payment,
        });
        startPolling(result.payment.transactionId);
      } else {
        update({
          stage: result.kind === 'notice' ? 'enter-details' : 'failed',
          error: result.message,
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
