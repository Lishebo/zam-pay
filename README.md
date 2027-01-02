# ZamPay

An early-stage Zambian mobile money payment gateway that aims to put **MTN Mobile Money**, **Airtel Money**, and **Zamtel Kwacha** behind a single API.

It has a Node.js/Express backend, a React checkout page, and a TypeScript SDK for merchants.

> **Status: early stage. Do not use this with real money yet.** The provider integrations have not been verified against live provider APIs, and there is no merchant account system. See [Known Limitations](#known-limitations).

---

## Features

- **Provider integrations** — Code for the MTN MoMo Collection API, Airtel Money Collection API, and Zamtel Kwacha. Zamtel also has a simulation mode that needs no credentials
- **Single payment API** — One request format for all three providers; the caller chooses the provider
- **USSD push payments** — Asks the provider to prompt the customer, who confirms with their PIN
- **Duplicate protection** — Each merchant reference can be charged only once, enforced by a database constraint
- **Payment links (API only)** — Your server creates a link for one payment with a fixed amount. The checkout page does not open these links yet
- **Status tracking** — Payment status is stored and refreshed from the provider when you request it
- **Checkout page** — A React demo with provider selection, amount entry, confirmation, status polling, and a receipt
- **Basic API protection** — API key check, rate limiting on payment endpoints, Zod input validation, Helmet headers

---

## Known Limitations

- **Webhooks are not authenticated.** The server does not trust the status in a callback; it asks the provider before updating a payment. Callback handling has only been tested with mocked providers
- **Request signatures are not checked.** The SDK sends an HMAC signature, but the server does not verify it
- **One merchant only.** The merchant key comes from environment variables; there are no merchant accounts
- **The checkout page contains the API key.** Anyone who opens the page can read it, so treat it as a demo. It uses the demo key, so it does not work with a server that has its own key
- **Some provider timeouts may never resolve by themselves.** If a charge request times out or its connection drops, the payment stays `PENDING` until a status check or webhook settles it, because the customer may have been charged. It stays `PENDING` if the provider never received the request. Confirm with the provider before charging again under a new reference
- **Looking up a timed-out Zamtel payment is unconfirmed.** The lookup uses the ID we sent, but Zamtel can reply with a different one, and it has no public documentation to check against. The Airtel lookup also uses our ID and has not been tested against its API
- **The checkout page waits for an unresolved payment.** It will not send another payment until the earlier one is settled. It forgets the earlier one when the browser tab is closed
- **A server crash during a charge request** leaves the payment `INITIATED` without a provider ID, so it cannot be looked up
- **Phone numbers are not checked against the chosen provider**
- **The SDK is not published to npm.** Build it from this repository (see [SDK Usage](#sdk-usage))
- **The health endpoint returns fixed values** for provider status
- **`zam-pay-qr.jsx` is a visual mock-up.** Its QR codes are not scannable and its payments are simulated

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
│   │   └── utils/           # Phone normalization, HMAC, UUID, errors
│   ├── test/                # Automated tests (providers mocked)
│   └── prisma/              # Database schema (SQLite)
│
├── client/                  # React payment form (Vite + TypeScript)
│   └── src/
│       ├── App.tsx          # Payment gateway UI
│       ├── hooks/           # usePayment state machine with status polling
│       └── api/             # Backend API client
│
└── sdk/                     # Merchant integration SDK
    └── src/index.ts         # ZamPay class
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

Edit `server/.env` with your provider credentials. For development, the defaults work with Zamtel in simulation mode. MTN and Airtel need your own sandbox credentials.

### 3. Set up the database

```bash
cd server
npx prisma db push
```

If you already have a database from an earlier version, Prisma will ask you to add `--accept-data-loss` because of the new unique constraint on merchant and reference. Back up first. The command fails if the table already contains duplicate references, so resolve those before retrying.

Run `npx prisma db push` again after updating ZamPay, because the server needs the current tables.

### 4. Start the gateway

```bash
# Terminal 1 — API server
cd server && npm run dev

# Terminal 2 — React frontend
cd client && npm run dev
```

The API runs on `http://localhost:3001` and the frontend on `http://localhost:5173`.

### 5. Run the tests

```bash
cd server && npm test
```

The tests cover phone number normalisation, provider detection, duplicate payments, forged webhooks, unknown payment outcomes, retries on the checkout page, waiting for payments and using payment links with the SDK, rate limits, the merchant key check at startup, and payment links. They use mocked providers and a temporary SQLite database, and never call provider APIs.

GitHub also runs these tests, on Node.js 18 and 24, and builds the server, checkout page and SDK for every pull request and every change to `main`.

---

## API Reference

All endpoints that start or check payments require the `X-API-Key` header, except the two [payment link](#payment-links) endpoints for customers.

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

**Duplicate requests:** `externalId` identifies the payment and can be charged once per merchant.

- Repeating a request with the same `externalId`, amount, phone number, and provider returns the original payment without charging again, even if that payment failed
- Reusing an `externalId` with a different amount, phone number, or provider returns `409` with the code `DUPLICATE_REFERENCE`
- To try again after a `FAILED` payment, use a new `externalId`. Do not do this while a payment is `INITIATED` or `PENDING`, because the customer may already have been charged

References are tied to the merchant API key, so changing the key starts a new set of references.

### Check Status

```
GET /api/v1/payments/:transactionId/status
```

Returns the same response shape. If the payment is still pending, the server asks the provider for the latest status first.

**Transaction statuses:** `INITIATED` → `PENDING` → `SUCCESSFUL` | `FAILED` | `CANCELLED` | `TIMEOUT`

### Payment Links

A payment link lets a customer pay without your API key reaching their browser. **The checkout page does not open these links yet**, so for now only the API and the [SDK](#payment-links-with-the-sdk) support them.

**From your server**, with the `X-API-Key` header:

```
POST /api/v1/checkouts
GET  /api/v1/checkouts/:checkoutId
```

```json
{
  "amount": 150.00,
  "reference": "INV-001",
  "description": "Two bags of maize"
}
```

Both return the checkout, including its `checkoutId`, `status` and the `url` to send to the customer. `description` is optional. Confirm that the status is `PAID` from your server before delivering anything; do not rely on what the customer's browser shows.

| Status | Meaning |
|---|---|
| `OPEN` | Waiting for the customer to pay, or to try again after a failed attempt |
| `PENDING` | A payment was started and may still go through |
| `PAID` | Paid |
| `FAILED` | All 5 attempts failed. Create a checkout with a new reference |
| `EXPIRED` | Not paid within 30 minutes |

- Repeating a request with the same details returns the same link, and renews it for 30 minutes if it has expired
- Reusing a reference with a different amount or description, or one already used for a payment without a link, returns `409` with the code `DUPLICATE_REFERENCE`
- A link never charges again while a payment might still go through. The customer can only retry once the provider confirms that the last attempt failed, was cancelled, or timed out
- Retries appear as separate payments, with `-try2`, `-try3` and so on added to your reference

**From the customer's browser**, with the token after the `#` in the link sent as the `X-Checkout-Token` header:

```
GET  /api/v1/checkout
POST /api/v1/checkout/pay      { "provider": "mtn", "phoneNumber": "0961234567" }
```

Anyone who has the link can see the amount, reference and description, and can send up to 5 payment prompts.

### Rate Limits

Limits are per IP address and counted separately, so checking payments does not use up the limit for starting them:

- **Starting payments:** 100 requests per 15 minutes. Creating payment links and paying through them each have a separate limit of the same size
- **Checking status:** 600 requests per minute for each kind of check, enough for about 30 payments being checked every 3 seconds

Requests over a limit get `429` with the code `RATE_LIMIT`.

### Webhooks

```
POST /api/v1/webhooks/mtn      (PUT is also accepted)
POST /api/v1/webhooks/airtel
POST /api/v1/webhooks/zamtel
```

A callback prompts the server to ask the provider for the payment's real status, which it then saves. The status in the callback itself is ignored, and a finished payment is never changed.

The endpoints return `200` for any known provider, even if processing fails, and are limited to 120 requests per minute per IP address. If a callback is missed, checking the payment status also asks the provider.

### Health Check

```
GET /api/v1/health
```

---

## SDK Usage

The SDK is not published to npm. Build it first:

```bash
cd sdk && npm install && npm run build
```

Then install that folder in your own project with `npm install /path/to/zam-pay/sdk`. It needs Node.js 18+ and must run on a server, because it uses your API secret.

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

// Or wait for completion (polls every 3s, gives up after 5min)
const result = await zampay.waitForCompletion(payment.transactionId, {
  pollInterval: 3000,
  timeout: 300000,
  onStatusChange: (status) => console.log('Status:', status),
});

if (result.status === 'SUCCESSFUL') {
  console.log('Payment confirmed!');
}
```

If `waitForCompletion` gives up, it throws a `ZamPayError` with the code `PAYMENT_UNCONFIRMED`. The payment may still go through, so check it again with `getStatus` and do not charge again under a new reference. A wrong API key or payment ID is reported straight away; network and server errors are retried.

### Payment links with the SDK

The checkout page does not open these links yet (see [Payment Links](#payment-links)).

```typescript
// Create the link and send the customer to checkout.url
const checkout = await zampay.createCheckout({
  amount: 150.00,
  reference: 'INV-002',
  description: 'Two bags of maize',
});

// Check it once
const current = await zampay.getCheckout(checkout.checkoutId);

// Or wait for the result (polls every 3s, gives up after 35min)
const outcome = await zampay.waitForCheckout(checkout.checkoutId);

if (outcome.status === 'PAID') {
  console.log('Payment confirmed!');
}
```

`waitForCheckout` returns when the link is `PAID`, `FAILED` or `EXPIRED`, and keeps waiting after a failed attempt because the customer can try again. If it gives up, it throws `PAYMENT_UNCONFIRMED`, as above. The wait is lost if your server restarts, so save `checkoutId` with the order and check it again with `getCheckout`.

---

## Phone Number Handling

The gateway converts Zambian phone numbers to one format. The code can also detect the provider from the prefix, but the API does not use this yet, so `provider` is required in every request:

| Input | Normalized | Detected provider |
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
DATABASE_URL=file:./dev.db   # SQLite
API_PORT=3001
CORS_ORIGIN=http://localhost:5173
CHECKOUT_URL=http://localhost:5173   # Where the checkout page is hosted, used in payment links

# Merchant Auth
MERCHANT_API_KEY=zpk_test_zampaydemo2024   # Public demo key, for local use only
MERCHANT_API_SECRET=zps_test_secret_key_change_in_production
```

The demo merchant key is public, so on any server that other people can reach, set `NODE_ENV=production` and a long, random `MERCHANT_API_KEY`. In production the server refuses to start if the key is missing or is the demo key. Without `NODE_ENV=production` it does not check, and accepts the demo key if no other is set.

You can generate a key with:

```bash
node -e "console.log('zpk_live_' + require('crypto').randomBytes(32).toString('hex'))"
```

Duplicate protection is tied to the merchant key. After changing the key, a reference used under the old one can be charged again, so settle or stop retrying earlier payments first.

---

## Before Production

This project is not ready for production. At a minimum, it still needs:

1. Webhook authentication, where the provider supports it
2. Testing against each provider's sandbox, then its live API
3. A way to settle payments whose outcome stays unknown, including a confirmed Zamtel lookup
4. Merchant accounts with their own keys, and server-side signature checks
5. A checkout flow that does not expose the merchant API key
6. A production database with migrations (only SQLite is configured today)

---

## Tech Stack

- **Backend:** Node.js, Express, TypeScript, Prisma, SQLite
- **Frontend:** React, Vite, TypeScript
- **Security:** Helmet, CORS, express-rate-limit, Zod validation
- **Logging:** Winston, plain-text console output

---

## License

[MIT](LICENSE)
