# ZamPay

A production-ready Zambian mobile money payment gateway that integrates **MTN Mobile Money**, **Airtel Money**, and **Zamtel Kwacha** into a single unified API.

Built with a Node.js/Express backend, React frontend, and an SDK for easy merchant integration.

---

## Features

- **Real Provider APIs** — Connects to MTN MoMo Collection API, Airtel Money Collection API, and Zamtel Kwacha Pay Bill API using their official sandbox and production endpoints
- **Unified Payment Interface** — One API to initiate payments across all three providers, with automatic phone number-based provider detection
- **USSD Push Payments** — Sends a payment prompt directly to the customer's phone; they confirm with their PIN
- **Transaction Lifecycle** — Full status tracking from initiation through pending, success, or failure, with webhook support
- **Professional Checkout UI** — Clean, responsive React payment form with provider selection, amount entry, confirmation, real-time polling, and receipts
- **Merchant SDK** — NPM-publishable library with HMAC-signed requests for server-to-server integration
- **Security** — API key authentication, HMAC signature verification, rate limiting, Zod input validation, Helmet headers

---

## Architecture

```
zam-pay/
├── server/                  # Express.js API (TypeScript)
│   ├── src/
│   │   ├── providers/       # MTN, Airtel, Zamtel API integrations
│   │   ├── services/        # Payment lifecycle orchestration
│   │   ├── routes/          # REST endpoints
│   │   ├── middleware/      # Auth, rate limiting, error handling
│   │   └── utils/           # Phone normalization, HMAC, UUID
│   └── prisma/              # Database schema (SQLite dev / PostgreSQL prod)
│
├── client/                  # React payment form (Vite + TypeScript)
│   └── src/
│       ├── App.tsx          # Payment gateway UI
│       ├── hooks/           # usePayment state machine with status polling
│       └── api/             # Backend API client
│
└── sdk/                     # Merchant integration SDK
    └── src/index.ts         # ZamPay class with HMAC signing
```

---

## Provider Details

| Provider | Auth Method | Sandbox URL | Phone Prefixes |
|----------|-------------|-------------|----------------|
| **MTN MoMo** | Subscription Key + OAuth2 | `sandbox.momodeveloper.mtn.com` | 096x, 076x |
| **Airtel Money** | OAuth2 Client Credentials | `openapiuat.airtel.africa` | 097x, 077x |
| **Zamtel Kwacha** | Basic Auth + ThirdPartyID | Contact Zamtel commercial team | 095x, 075x |

### MTN MoMo Collection API

Uses the 4-step authentication flow:
1. Create API User (sandbox only)
2. Generate API Key
3. Get OAuth2 access token (cached with auto-refresh)
4. `POST /collection/v1_0/requesttopay` — sends USSD push to customer

Register at [momodeveloper.mtn.com](https://momodeveloper.mtn.com) to get your subscription key.

### Airtel Money Collection API

Uses OAuth2 client credentials:
1. `POST /auth/oauth2/token` — get access token
2. `POST /merchant/v1/payments/` — initiate USSD push (requires `X-Country: ZM`, `X-Currency: ZMW` headers)

Register at [developers.airtel.africa](https://developers.airtel.africa) to get your client ID and secret.

### Zamtel Kwacha

Zamtel does not offer a public developer portal. Contact the Zamtel commercial team for:
- ThirdPartyID
- Password
- Shortcode

The provider includes a **simulation mode** for development that auto-completes payments after 5 seconds. Set `ZAMTEL_SIMULATE=true` in your `.env`.

---

## Quick Start

### Prerequisites

- Node.js 18+
- npm 9+

### 1. Install dependencies

```bash
cd server && npm install
cd ../client && npm install
```

### 2. Configure environment

```bash
cp .env.example server/.env
```

Edit `server/.env` with your provider credentials. For development, the defaults work with Zamtel in simulation mode.

### 3. Set up the database

```bash
cd server
npx prisma db push
```

### 4. Start the gateway

```bash
# Terminal 1 — API server
cd server && npm run dev

# Terminal 2 — React frontend
cd client && npm run dev
```

The API runs on `http://localhost:3001` and the frontend on `http://localhost:5173`.

---

## API Reference

All payment endpoints require the `X-API-Key` header.

### Initiate Payment

```
POST /api/v1/payments/initiate
```

```json
{
  "provider": "mtn",
  "amount": 150.00,
  "phoneNumber": "0961234567",
  "externalId": "INV-001",
  "payerMessage": "Payment for invoice 001"
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "transactionId": "d4f5a6b7-...",
    "providerTransactionId": "c3e4d5f6-...",
    "provider": "mtn",
    "status": "PENDING",
    "amount": 150,
    "currency": "ZMW",
    "phoneNumber": "260961234567",
    "externalId": "INV-001",
    "createdAt": "2024-01-15T10:30:00.000Z"
  }
}
```

### Check Status

```
GET /api/v1/payments/:transactionId/status
```

Returns the same response shape. The server automatically polls the provider for the latest status when the transaction is still pending.

**Transaction statuses:** `INITIATED` → `PENDING` → `SUCCESSFUL` | `FAILED` | `CANCELLED` | `TIMEOUT`

### Webhooks

```
POST /api/v1/webhooks/mtn
POST /api/v1/webhooks/airtel
POST /api/v1/webhooks/zamtel
```

Provider callbacks are received here and automatically update the transaction in the database. Always returns `200` to acknowledge receipt.

### Health Check

```
GET /api/v1/health
```

---

## SDK Usage

For server-to-server integration from your own Node.js application:

```typescript
import { ZamPay } from 'zampay-sdk';

const zampay = new ZamPay({
  apiKey: 'zpk_live_your_key',
  apiSecret: 'zps_live_your_secret',
  baseUrl: 'https://your-gateway.com',
});

// Initiate a payment
const payment = await zampay.pay({
  provider: 'mtn',
  amount: 150.00,
  phoneNumber: '0961234567',
  reference: 'INV-001',
});

console.log(payment.transactionId); // "d4f5a6b7-..."
console.log(payment.status);        // "PENDING"

// Check status manually
const status = await zampay.getStatus(payment.transactionId);

// Or wait for completion (polls every 3s, times out at 5min)
const result = await zampay.waitForCompletion(payment.transactionId, {
  pollInterval: 3000,
  timeout: 300000,
  onStatusChange: (status) => console.log('Status:', status),
});

if (result.status === 'SUCCESSFUL') {
  console.log('Payment confirmed!');
}
```

---

## Phone Number Handling

The gateway automatically normalizes Zambian phone numbers and detects the provider:

| Input | Normalized | Provider |
|-------|-----------|----------|
| `0961234567` | `260961234567` | MTN |
| `+260971234567` | `260971234567` | Airtel |
| `095 123 4567` | `260951234567` | Zamtel |
| `961234567` | `260961234567` | MTN |

Airtel's API requires numbers without the country code — this conversion is handled automatically.

---

## Environment Variables

```env
# MTN MoMo
MTN_SUBSCRIPTION_KEY=        # From momodeveloper.mtn.com
MTN_API_USER_ID=             # Provisioned API user
MTN_API_KEY=                 # Generated API key
MTN_TARGET_ENVIRONMENT=sandbox
MTN_BASE_URL=https://sandbox.momodeveloper.mtn.com
MTN_CALLBACK_URL=            # Your public webhook URL

# Airtel Money
AIRTEL_CLIENT_ID=            # From developers.airtel.africa
AIRTEL_CLIENT_SECRET=
AIRTEL_BASE_URL=https://openapiuat.airtel.africa
AIRTEL_COUNTRY=ZM
AIRTEL_CURRENCY=ZMW

# Zamtel Kwacha
ZAMTEL_THIRD_PARTY_ID=       # From Zamtel commercial team
ZAMTEL_PASSWORD=
ZAMTEL_SHORTCODE=
ZAMTEL_BASE_URL=
ZAMTEL_SIMULATE=true         # Set to false when you have real credentials

# Application
DATABASE_URL=file:./dev.db   # SQLite for dev, PostgreSQL URL for prod
API_PORT=3001
CORS_ORIGIN=http://localhost:5173

# Merchant Auth
MERCHANT_API_KEY=zpk_test_zampaydemo2024
MERCHANT_API_SECRET=zps_test_secret_key_change_in_production
```

---

## Going to Production

1. **Get provider credentials** — Register with MTN and Airtel developer portals, contact Zamtel commercial team
2. **Switch to PostgreSQL** — Change `DATABASE_URL` to a PostgreSQL connection string, update `provider` in `prisma/schema.prisma` to `postgresql`
3. **Set up webhooks** — Point provider callbacks to your public URL (`https://yourdomain.com/api/v1/webhooks/:provider`)
4. **Generate merchant keys** — Replace test API key and secret with strong random values
5. **Set `ZAMTEL_SIMULATE=false`** — Once you have Zamtel credentials
6. **Deploy** — The server is a standard Node.js app; deploy to any cloud provider

---

## Tech Stack

- **Backend:** Node.js, Express, TypeScript, Prisma, SQLite/PostgreSQL
- **Frontend:** React, Vite, TypeScript
- **Security:** Helmet, CORS, express-rate-limit, Zod validation, HMAC-SHA256 signing
- **Logging:** Winston with structured JSON output

---

## License

MIT
