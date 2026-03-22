// ============================================
// ZamPay API Client
// ============================================

const API_BASE = '/api/v1';
const API_KEY = 'zpk_test_zampaydemo2024'; // In production, this comes from merchant config

export interface InitiatePaymentRequest {
  provider: 'mtn' | 'airtel' | 'zamtel';
  amount: number;
  phoneNumber: string;
  externalId: string;
  payerMessage?: string;
}

export interface PaymentResponse {
  transactionId: string;
  providerTransactionId: string;
  provider: string;
  status: string;
  amount: number;
  currency: string;
  phoneNumber: string;
  externalId: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: any[] };
}

async function apiCall<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': API_KEY,
      ...options.headers,
    },
  });

  const data = await response.json();
  return data;
}

export async function initiatePayment(
  request: InitiatePaymentRequest
): Promise<ApiResponse<PaymentResponse>> {
  return apiCall<PaymentResponse>('/payments/initiate', {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

export async function checkPaymentStatus(
  transactionId: string
): Promise<ApiResponse<PaymentResponse>> {
  return apiCall<PaymentResponse>(`/payments/${transactionId}/status`);
}
