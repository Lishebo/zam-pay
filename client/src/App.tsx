// ============================================
// ZamPay — Professional Payment Gateway UI
// ============================================

import React, { useState } from 'react';
import { usePayment, Provider, PaymentStage } from './hooks/usePayment';

// ---- Provider Config ----
const PROVIDERS = {
  mtn: {
    name: 'MTN MoMo',
    color: '#FFCB05',
    textColor: '#1A1A1A',
    gradient: 'linear-gradient(135deg, #FFCB05 0%, #FFA500 100%)',
    icon: '📱',
    prefixes: '096x, 076x',
    description: 'MTN Mobile Money',
  },
  airtel: {
    name: 'Airtel Money',
    color: '#ED1C24',
    textColor: '#FFFFFF',
    gradient: 'linear-gradient(135deg, #ED1C24 0%, #B91C1C 100%)',
    icon: '📲',
    prefixes: '097x, 077x',
    description: 'Airtel Money',
  },
  zamtel: {
    name: 'Zamtel Kwacha',
    color: '#00A651',
    textColor: '#FFFFFF',
    gradient: 'linear-gradient(135deg, #00A651 0%, #059669 100%)',
    icon: '💳',
    prefixes: '095x, 075x',
    description: 'Zamtel Kwacha',
  },
} as const;

// ---- Styles ----
const styles = {
  // Global
  container: {
    minHeight: '100vh',
    background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 50%, #0F172A 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
    padding: '20px',
  } as React.CSSProperties,

  card: {
    background: '#FFFFFF',
    borderRadius: '24px',
    width: '100%',
    maxWidth: '480px',
    boxShadow: '0 25px 60px rgba(0,0,0,0.3), 0 0 0 1px rgba(255,255,255,0.05)',
    overflow: 'hidden',
    position: 'relative' as const,
  } as React.CSSProperties,

  header: {
    background: 'linear-gradient(135deg, #1E40AF 0%, #7C3AED 100%)',
    padding: '28px 32px 24px',
    color: '#FFFFFF',
  } as React.CSSProperties,

  headerTitle: {
    fontSize: '24px',
    fontWeight: 700,
    margin: 0,
    letterSpacing: '-0.5px',
  } as React.CSSProperties,

  headerSub: {
    fontSize: '14px',
    opacity: 0.85,
    marginTop: '4px',
    fontWeight: 400,
  } as React.CSSProperties,

  body: {
    padding: '28px 32px 32px',
  } as React.CSSProperties,

  // Provider cards
  providerGrid: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '14px',
  } as React.CSSProperties,

  providerCard: (provider: Provider, isHovered: boolean) => ({
    background: isHovered ? PROVIDERS[provider].gradient : '#F8FAFC',
    border: isHovered ? 'none' : '2px solid #E2E8F0',
    borderRadius: '16px',
    padding: '20px 24px',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
    transition: 'all 0.25s ease',
    transform: isHovered ? 'translateY(-2px) scale(1.01)' : 'none',
    boxShadow: isHovered ? '0 8px 25px rgba(0,0,0,0.15)' : '0 1px 3px rgba(0,0,0,0.05)',
    color: isHovered ? PROVIDERS[provider].textColor : '#1E293B',
  }) as React.CSSProperties,

  providerIcon: {
    fontSize: '28px',
    width: '48px',
    height: '48px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(255,255,255,0.2)',
    borderRadius: '12px',
    flexShrink: 0,
  } as React.CSSProperties,

  providerName: {
    fontSize: '17px',
    fontWeight: 600,
  } as React.CSSProperties,

  providerPrefixes: {
    fontSize: '13px',
    opacity: 0.7,
    marginTop: '2px',
  } as React.CSSProperties,

  providerArrow: {
    marginLeft: 'auto',
    fontSize: '18px',
    opacity: 0.5,
  } as React.CSSProperties,

  // Form
  formGroup: {
    marginBottom: '20px',
  } as React.CSSProperties,

  label: {
    display: 'block',
    fontSize: '13px',
    fontWeight: 600,
    color: '#475569',
    marginBottom: '8px',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px',
  } as React.CSSProperties,

  input: {
    width: '100%',
    padding: '14px 16px',
    fontSize: '16px',
    border: '2px solid #E2E8F0',
    borderRadius: '12px',
    outline: 'none',
    transition: 'border-color 0.2s, box-shadow 0.2s',
    fontFamily: 'inherit',
    boxSizing: 'border-box' as const,
    background: '#F8FAFC',
  } as React.CSSProperties,

  inputFocused: {
    borderColor: '#6366F1',
    boxShadow: '0 0 0 3px rgba(99, 102, 241, 0.15)',
    background: '#FFFFFF',
  } as React.CSSProperties,

  amountInput: {
    fontSize: '32px',
    fontWeight: 700,
    textAlign: 'center' as const,
    padding: '20px 16px',
    letterSpacing: '-1px',
  } as React.CSSProperties,

  currencyLabel: {
    textAlign: 'center' as const,
    fontSize: '14px',
    color: '#94A3B8',
    fontWeight: 500,
    marginTop: '4px',
  } as React.CSSProperties,

  // Buttons
  primaryBtn: (provider?: Provider) => ({
    width: '100%',
    padding: '16px',
    fontSize: '16px',
    fontWeight: 600,
    border: 'none',
    borderRadius: '14px',
    cursor: 'pointer',
    background: provider ? PROVIDERS[provider].gradient : 'linear-gradient(135deg, #6366F1 0%, #8B5CF6 100%)',
    color: provider ? PROVIDERS[provider].textColor : '#FFFFFF',
    transition: 'all 0.2s ease',
    fontFamily: 'inherit',
    letterSpacing: '0.3px',
    boxShadow: '0 4px 15px rgba(99, 102, 241, 0.3)',
  }) as React.CSSProperties,

  secondaryBtn: {
    width: '100%',
    padding: '14px',
    fontSize: '15px',
    fontWeight: 500,
    border: '2px solid #E2E8F0',
    borderRadius: '14px',
    cursor: 'pointer',
    background: 'transparent',
    color: '#64748B',
    transition: 'all 0.2s',
    fontFamily: 'inherit',
    marginTop: '10px',
  } as React.CSSProperties,

  disabledBtn: {
    opacity: 0.5,
    cursor: 'not-allowed',
  } as React.CSSProperties,

  // Confirmation
  confirmRow: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '14px 0',
    borderBottom: '1px solid #F1F5F9',
    fontSize: '15px',
  } as React.CSSProperties,

  confirmLabel: {
    color: '#94A3B8',
    fontWeight: 500,
  } as React.CSSProperties,

  confirmValue: {
    color: '#1E293B',
    fontWeight: 600,
    textAlign: 'right' as const,
  } as React.CSSProperties,

  confirmAmount: {
    fontSize: '36px',
    fontWeight: 700,
    textAlign: 'center' as const,
    color: '#1E293B',
    padding: '24px 0 8px',
    letterSpacing: '-1px',
  } as React.CSSProperties,

  confirmCurrency: {
    textAlign: 'center' as const,
    fontSize: '14px',
    color: '#94A3B8',
    marginBottom: '24px',
  } as React.CSSProperties,

  // Processing
  processingContainer: {
    textAlign: 'center' as const,
    padding: '40px 0',
  } as React.CSSProperties,

  spinner: {
    width: '64px',
    height: '64px',
    border: '4px solid #E2E8F0',
    borderTopColor: '#6366F1',
    borderRadius: '50%',
    animation: 'spin 1s linear infinite',
    margin: '0 auto 24px',
  } as React.CSSProperties,

  processingText: {
    fontSize: '18px',
    fontWeight: 600,
    color: '#1E293B',
    marginBottom: '8px',
  } as React.CSSProperties,

  processingHint: {
    fontSize: '14px',
    color: '#94A3B8',
    lineHeight: 1.6,
  } as React.CSSProperties,

  // Result
  resultIcon: {
    fontSize: '56px',
    textAlign: 'center' as const,
    marginBottom: '16px',
  } as React.CSSProperties,

  resultTitle: {
    fontSize: '22px',
    fontWeight: 700,
    textAlign: 'center' as const,
    marginBottom: '8px',
  } as React.CSSProperties,

  resultMessage: {
    fontSize: '14px',
    color: '#94A3B8',
    textAlign: 'center' as const,
    marginBottom: '28px',
    lineHeight: 1.5,
  } as React.CSSProperties,

  receiptBox: {
    background: '#F8FAFC',
    borderRadius: '16px',
    padding: '20px 24px',
    marginBottom: '24px',
  } as React.CSSProperties,

  // Error
  errorBanner: {
    background: '#FEF2F2',
    border: '1px solid #FECACA',
    borderRadius: '12px',
    padding: '14px 16px',
    color: '#DC2626',
    fontSize: '14px',
    marginBottom: '20px',
    lineHeight: 1.5,
  } as React.CSSProperties,

  // Provider badge
  providerBadge: (provider: Provider) => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    background: PROVIDERS[provider].gradient,
    color: PROVIDERS[provider].textColor,
    padding: '8px 16px',
    borderRadius: '100px',
    fontSize: '14px',
    fontWeight: 600,
    margin: '0 auto 20px',
  }) as React.CSSProperties,

  // Secure badge
  secureBadge: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    fontSize: '12px',
    color: '#94A3B8',
    marginTop: '20px',
    padding: '12px 0 0',
  } as React.CSSProperties,
};

// ---- CSS Keyframes (injected once) ----
const injectKeyframes = () => {
  if (typeof document === 'undefined') return;
  if (document.getElementById('zampay-keyframes')) return;
  const style = document.createElement('style');
  style.id = 'zampay-keyframes';
  style.textContent = `
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { margin: 0; }
    input:focus { outline: none; border-color: #6366F1 !important; box-shadow: 0 0 0 3px rgba(99,102,241,0.15) !important; background: #fff !important; }
  `;
  document.head.appendChild(style);
};

// ---- Components ----

function ProviderSelector({ onSelect }: { onSelect: (p: Provider) => void }) {
  const [hovered, setHovered] = useState<Provider | null>(null);

  return (
    <div style={{ animation: 'fadeIn 0.3s ease' }}>
      <p style={{ fontSize: '15px', color: '#64748B', marginBottom: '20px', lineHeight: 1.5 }}>
        Select your mobile money provider to continue with payment.
      </p>
      <div style={styles.providerGrid}>
        {(Object.keys(PROVIDERS) as Provider[]).map((id) => {
          const p = PROVIDERS[id];
          return (
            <div
              key={id}
              style={styles.providerCard(id, hovered === id)}
              onClick={() => onSelect(id)}
              onMouseEnter={() => setHovered(id)}
              onMouseLeave={() => setHovered(null)}
            >
              <div style={styles.providerIcon}>{p.icon}</div>
              <div>
                <div style={styles.providerName}>{p.name}</div>
                <div style={styles.providerPrefixes}>{p.prefixes}</div>
              </div>
              <div style={styles.providerArrow}>→</div>
            </div>
          );
        })}
      </div>
      <div style={styles.secureBadge}>
        🔒 256-bit encrypted &bull; PCI DSS Compliant
      </div>
    </div>
  );
}

function PaymentForm({
  provider,
  amount,
  phoneNumber,
  reference,
  onChange,
  onSubmit,
  onBack,
  error,
}: {
  provider: Provider;
  amount: string;
  phoneNumber: string;
  reference: string;
  onChange: (d: { amount: string; phoneNumber: string; reference: string }) => void;
  onSubmit: () => void;
  onBack: () => void;
  error: string | null;
}) {
  const p = PROVIDERS[provider];
  const isValid = parseFloat(amount) > 0 && phoneNumber.replace(/\D/g, '').length >= 9;

  return (
    <div style={{ animation: 'fadeIn 0.3s ease' }}>
      <div style={{ textAlign: 'center', marginBottom: '24px' }}>
        <div style={styles.providerBadge(provider)}>
          {p.icon} {p.name}
        </div>
      </div>

      {error && <div style={styles.errorBanner}>{error}</div>}

      <div style={styles.formGroup}>
        <label style={styles.label}>Amount (ZMW)</label>
        <input
          type="number"
          inputMode="decimal"
          placeholder="0.00"
          value={amount}
          onChange={(e) => onChange({ amount: e.target.value, phoneNumber, reference })}
          style={{ ...styles.input, ...styles.amountInput }}
          min="1"
          step="0.01"
        />
        <div style={styles.currencyLabel}>Zambian Kwacha</div>
      </div>

      <div style={styles.formGroup}>
        <label style={styles.label}>Phone Number</label>
        <input
          type="tel"
          placeholder={provider === 'mtn' ? '096X XXX XXXX' : provider === 'airtel' ? '097X XXX XXXX' : '095X XXX XXXX'}
          value={phoneNumber}
          onChange={(e) => onChange({ amount, phoneNumber: e.target.value, reference })}
          style={styles.input}
          maxLength={15}
        />
      </div>

      <div style={styles.formGroup}>
        <label style={styles.label}>Reference (Optional)</label>
        <input
          type="text"
          placeholder="Invoice or order number"
          value={reference}
          onChange={(e) => onChange({ amount, phoneNumber, reference: e.target.value })}
          style={styles.input}
        />
      </div>

      <button
        style={{
          ...styles.primaryBtn(provider),
          ...(isValid ? {} : styles.disabledBtn),
        }}
        onClick={onSubmit}
        disabled={!isValid}
      >
        Continue — K{amount || '0.00'}
      </button>

      <button style={styles.secondaryBtn} onClick={onBack}>
        ← Choose another provider
      </button>
    </div>
  );
}

function ConfirmScreen({
  provider,
  amount,
  phoneNumber,
  reference,
  onConfirm,
  onBack,
  isLoading,
}: {
  provider: Provider;
  amount: string;
  phoneNumber: string;
  reference: string;
  onConfirm: () => void;
  onBack: () => void;
  isLoading: boolean;
}) {
  const p = PROVIDERS[provider];

  return (
    <div style={{ animation: 'fadeIn 0.3s ease' }}>
      <div style={{ textAlign: 'center' }}>
        <div style={styles.providerBadge(provider)}>
          {p.icon} {p.name}
        </div>
      </div>

      <div style={styles.confirmAmount}>K{parseFloat(amount).toFixed(2)}</div>
      <div style={styles.confirmCurrency}>Zambian Kwacha</div>

      <div style={styles.receiptBox}>
        <div style={styles.confirmRow}>
          <span style={styles.confirmLabel}>Provider</span>
          <span style={styles.confirmValue}>{p.name}</span>
        </div>
        <div style={styles.confirmRow}>
          <span style={styles.confirmLabel}>Phone</span>
          <span style={styles.confirmValue}>{phoneNumber}</span>
        </div>
        <div style={styles.confirmRow}>
          <span style={styles.confirmLabel}>Amount</span>
          <span style={styles.confirmValue}>K{parseFloat(amount).toFixed(2)}</span>
        </div>
        {reference && (
          <div style={{ ...styles.confirmRow, borderBottom: 'none' }}>
            <span style={styles.confirmLabel}>Reference</span>
            <span style={styles.confirmValue}>{reference}</span>
          </div>
        )}
      </div>

      <button
        style={{
          ...styles.primaryBtn(provider),
          ...(isLoading ? styles.disabledBtn : {}),
        }}
        onClick={onConfirm}
        disabled={isLoading}
      >
        {isLoading ? 'Processing...' : `Pay K${parseFloat(amount).toFixed(2)}`}
      </button>

      <button style={styles.secondaryBtn} onClick={onBack}>
        ← Edit details
      </button>

      <div style={styles.secureBadge}>
        🔒 Your payment is secured with end-to-end encryption
      </div>
    </div>
  );
}

function ProcessingScreen({ provider }: { provider: Provider }) {
  const p = PROVIDERS[provider];

  return (
    <div style={{ ...styles.processingContainer, animation: 'fadeIn 0.3s ease' }}>
      <div style={styles.spinner} />
      <div style={styles.processingText}>Processing Payment</div>
      <div style={styles.processingHint}>
        A USSD prompt has been sent to your phone.
        <br />
        Please enter your <strong>{p.name}</strong> PIN to confirm.
      </div>
      <div style={{ marginTop: '32px', animation: 'pulse 2s infinite' }}>
        <div style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          background: '#F0FDF4',
          color: '#16A34A',
          padding: '10px 20px',
          borderRadius: '100px',
          fontSize: '14px',
          fontWeight: 500,
        }}>
          📞 Waiting for confirmation...
        </div>
      </div>
    </div>
  );
}

function SuccessScreen({
  provider,
  amount,
  phoneNumber,
  transactionId,
  reference,
  completedAt,
  onDone,
}: {
  provider: Provider;
  amount: string;
  phoneNumber: string;
  transactionId: string;
  reference: string;
  completedAt?: string;
  onDone: () => void;
}) {
  const p = PROVIDERS[provider];

  return (
    <div style={{ animation: 'fadeIn 0.3s ease' }}>
      <div style={styles.resultIcon}>✅</div>
      <div style={{ ...styles.resultTitle, color: '#16A34A' }}>Payment Successful</div>
      <div style={styles.resultMessage}>
        Your payment of <strong>K{parseFloat(amount).toFixed(2)}</strong> via{' '}
        <strong>{p.name}</strong> has been processed successfully.
      </div>

      <div style={styles.receiptBox}>
        <div style={{ fontSize: '12px', fontWeight: 600, color: '#94A3B8', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '1px' }}>
          Transaction Receipt
        </div>
        <div style={styles.confirmRow}>
          <span style={styles.confirmLabel}>Transaction ID</span>
          <span style={{ ...styles.confirmValue, fontSize: '12px', fontFamily: 'monospace' }}>
            {transactionId.substring(0, 18)}...
          </span>
        </div>
        <div style={styles.confirmRow}>
          <span style={styles.confirmLabel}>Provider</span>
          <span style={styles.confirmValue}>{p.name}</span>
        </div>
        <div style={styles.confirmRow}>
          <span style={styles.confirmLabel}>Phone</span>
          <span style={styles.confirmValue}>{phoneNumber}</span>
        </div>
        <div style={styles.confirmRow}>
          <span style={styles.confirmLabel}>Amount</span>
          <span style={{ ...styles.confirmValue, color: '#16A34A', fontWeight: 700 }}>
            K{parseFloat(amount).toFixed(2)}
          </span>
        </div>
        {reference && (
          <div style={styles.confirmRow}>
            <span style={styles.confirmLabel}>Reference</span>
            <span style={styles.confirmValue}>{reference}</span>
          </div>
        )}
        <div style={{ ...styles.confirmRow, borderBottom: 'none' }}>
          <span style={styles.confirmLabel}>Date</span>
          <span style={styles.confirmValue}>
            {completedAt ? new Date(completedAt).toLocaleString() : new Date().toLocaleString()}
          </span>
        </div>
      </div>

      <button style={styles.primaryBtn()} onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function FailedScreen({
  error,
  onRetry,
  onReset,
}: {
  error: string;
  onRetry: () => void;
  onReset: () => void;
}) {
  return (
    <div style={{ animation: 'fadeIn 0.3s ease' }}>
      <div style={styles.resultIcon}>❌</div>
      <div style={{ ...styles.resultTitle, color: '#DC2626' }}>Payment Failed</div>
      <div style={styles.resultMessage}>{error}</div>

      <button style={styles.primaryBtn()} onClick={onRetry}>
        Try Again
      </button>
      <button style={styles.secondaryBtn} onClick={onReset}>
        Start Over
      </button>
    </div>
  );
}

// ---- Main App ----

export default function App() {
  injectKeyframes();

  const {
    state,
    selectProvider,
    setDetails,
    goToConfirm,
    goBack,
    submitPayment,
    reset,
  } = usePayment();

  const stageTitle: Record<PaymentStage, string> = {
    'select-provider': 'Choose Payment Method',
    'enter-details': 'Payment Details',
    'confirm': 'Confirm Payment',
    'processing': 'Processing',
    'success': 'Complete',
    'failed': 'Payment Failed',
  };

  const stageSubtitle: Record<PaymentStage, string> = {
    'select-provider': 'Secure mobile money payments',
    'enter-details': 'Enter your payment information',
    'confirm': 'Review and confirm your payment',
    'processing': 'Please wait...',
    'success': 'Thank you for your payment',
    'failed': 'Something went wrong',
  };

  return (
    <div style={styles.container}>
      <div style={styles.card}>
        {/* Header */}
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ fontSize: '28px' }}>💎</div>
            <div>
              <h1 style={styles.headerTitle}>ZamPay</h1>
              <p style={styles.headerSub}>{stageSubtitle[state.stage]}</p>
            </div>
          </div>
          {/* Step indicator */}
          <div style={{ display: 'flex', gap: '6px', marginTop: '20px' }}>
            {['select-provider', 'enter-details', 'confirm', 'processing'].map((step, i) => (
              <div
                key={step}
                style={{
                  flex: 1,
                  height: '3px',
                  borderRadius: '2px',
                  background:
                    i <= ['select-provider', 'enter-details', 'confirm', 'processing', 'success', 'failed']
                      .indexOf(state.stage)
                      ? 'rgba(255,255,255,0.9)'
                      : 'rgba(255,255,255,0.2)',
                  transition: 'background 0.3s ease',
                }}
              />
            ))}
          </div>
        </div>

        {/* Body */}
        <div style={styles.body}>
          {state.stage === 'select-provider' && (
            <ProviderSelector onSelect={selectProvider} />
          )}

          {state.stage === 'enter-details' && state.provider && (
            <PaymentForm
              provider={state.provider}
              amount={state.amount}
              phoneNumber={state.phoneNumber}
              reference={state.reference}
              onChange={setDetails}
              onSubmit={goToConfirm}
              onBack={goBack}
              error={state.error}
            />
          )}

          {state.stage === 'confirm' && state.provider && (
            <ConfirmScreen
              provider={state.provider}
              amount={state.amount}
              phoneNumber={state.phoneNumber}
              reference={state.reference}
              onConfirm={submitPayment}
              onBack={goBack}
              isLoading={state.isLoading}
            />
          )}

          {state.stage === 'processing' && state.provider && (
            <ProcessingScreen provider={state.provider} />
          )}

          {state.stage === 'success' && state.provider && (
            <SuccessScreen
              provider={state.provider}
              amount={state.amount}
              phoneNumber={state.phoneNumber}
              transactionId={state.transactionId || ''}
              reference={state.reference}
              completedAt={state.transaction?.completedAt}
              onDone={reset}
            />
          )}

          {state.stage === 'failed' && (
            <FailedScreen
              error={state.error || 'Unknown error'}
              onRetry={goBack}
              onReset={reset}
            />
          )}
        </div>
      </div>
    </div>
  );
}
