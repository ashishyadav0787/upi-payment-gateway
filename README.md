# UPI Payment Gateway Simulator

A backend system simulating core UPI payment flows — merchant onboarding, QR code generation, fund transfers, transaction history, status callbacks, and transaction reversal.

Built with **Node.js · Express · MongoDB · Redis · Docker**

---

## Features

| Feature | Details |
|---|---|
| Merchant Onboarding | Register, login (JWT), UPI ID auto-generation |
| KYC Verification | Submit GSTIN + PAN, auto-verified in simulator |
| QR Code Generation | Standard UPI deep-link QR, optional fixed amount |
| Fund Transfers | Wallet-to-wallet with Redis distributed locking |
| Idempotency | Redis-backed — zero duplicate credits under retries |
| Transaction History | Paginated, filterable by status / type |
| Transaction Status | Per-transaction lookup, access-controlled |
| Webhook Callbacks | Async HTTP callback fired on transfer completion |
| Transaction Reversal | Reverse within 60-second settlement window |
| Security | JWT auth, KYC gate, rate limiting, input validation |

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 20 |
| Framework | Express.js |
| Database | MongoDB (Mongoose) |
| Cache / Lock | Redis (ioredis) |
| Auth | JWT |
| QR Generation | qrcode |
| Containers | Docker + Docker Compose |
| Logging | Winston |

---

## Quick Start

### Option A — Docker (recommended, one command)

```bash
git clone https://github.com/ashishyadav0787/upi-payment-gateway.git
cd upi-payment-gateway
cp .env.example .env
docker-compose up --build
```

Services started:

| Service | URL |
|---|---|
| API | http://localhost:3000 |
| MongoDB | localhost:27017 |
| Redis | localhost:6379 |
| Mongo Express (DB UI) | http://localhost:8081 (admin / admin123) |

### Option B — Local

```bash
npm install
cp .env.example .env   # set JWT_SECRET and MONGO_URI
npm run dev
```

---

## API Reference

### Health
```
GET /health
```

---

### Merchants

#### Register
```http
POST /api/merchants/register
Content-Type: application/json

{
  "businessName": "Ashish Kirana Store",
  "ownerName":    "Ashish",
  "email":        "ashish@example.com",
  "phone":        "9876543210",
  "password":     "password123",
  "category":     "RETAIL"
}
```

#### Login
```http
POST /api/merchants/login

{
  "email":    "ashish@example.com",
  "password": "password123"
}
```
→ Returns `token`. Use as `Authorization: Bearer <token>` on all protected routes.

#### Get Profile
```http
GET /api/merchants/profile
Authorization: Bearer <token>
```

#### Submit KYC
```http
POST /api/merchants/kyc
Authorization: Bearer <token>

{
  "gstin":     "27AAPFU0939F1ZV",
  "panNumber": "AAPFU0939F"
}
```

#### Generate QR Code
```http
GET /api/merchants/qr?amount=500&remarks=Order123
Authorization: Bearer <token>
```
Returns a base64 PNG. Render with:
```html
<img src="data:image/png;base64,..." />
```

---

### Transactions

> All endpoints require `Authorization: Bearer <token>`  
> POST endpoints require `Idempotency-Key: <unique-uuid>` header

#### Credit Wallet (top-up)
```http
POST /api/transactions/credit
Authorization: Bearer <token>
Idempotency-Key: <uuid>

{
  "amount":  10000,
  "remarks": "Initial top-up"
}
```

#### Transfer Funds *(KYC required)*
```http
POST /api/transactions/transfer
Authorization: Bearer <token>
Idempotency-Key: <uuid>

{
  "receiverUpiId": "MER1ABC123@bharatpe",
  "amount":        500,
  "remarks":       "Payment for order #456",
  "callbackUrl":   "https://yourserver.com/webhook"
}
```

#### Transaction History
```http
GET /api/transactions?page=1&limit=10&status=SUCCESS&type=TRANSFER
Authorization: Bearer <token>
```

#### Transaction Status
```http
GET /api/transactions/:transactionId
Authorization: Bearer <token>
```

#### Reverse Transaction *(within 60 seconds)*
```http
POST /api/transactions/:transactionId/reverse
Authorization: Bearer <token>
```

---

## Architecture

```
Client Request
      │
      ▼
Express App
  ├─ Rate Limiter (100 req/15min per IP)
  ├─ JWT Auth Middleware
  ├─ KYC Gate (transfers only)
  └─ Idempotency Middleware (Redis)
          │
          ├─ /api/merchants  ──► MerchantController ──► MongoDB
          │
          └─ /api/transactions
                  │
                  ├─ Idempotency Check ──► Redis
                  ├─ Distributed Lock  ──► Redis (both wallets)
                  ├─ TransactionController ──► MongoDB
                  └─ Async Webhook ──► Merchant callbackUrl
```

---

## Idempotency Design

Every `POST /api/transactions/*` requires an `Idempotency-Key` header.

1. **First request** → Redis `SET key NX EX 86400` — reserves the key
2. After response — actual response is cached in Redis against the key
3. **Duplicate request** with same key → cached response returned instantly
4. **Result** — zero duplicate wallet credits even under network retries or client crashes

---

## Distributed Locking

Fund transfers acquire Redis locks on **both wallets** before modifying any balance:

- Lock: `SET lock:<upiId> 1 PX 10000 NX`
- Keys always locked in **sorted alphabetical order** → prevents deadlocks
- Released in `finally` block → always released even if an error occurs

---

## Project Structure

```
upi-payment-gateway/
├── src/
│   ├── app.js                        # Entry point
│   ├── config/
│   │   ├── database.js               # MongoDB connection
│   │   └── redis.js                  # Redis client
│   ├── controllers/
│   │   ├── merchantController.js     # Register, login, KYC, QR
│   │   └── transactionController.js  # Credit, transfer, history, status, reverse
│   ├── middleware/
│   │   ├── auth.js                   # JWT auth + KYC gate
│   │   ├── idempotency.js            # Redis idempotency
│   │   └── errorHandler.js           # Global error handler
│   ├── models/
│   │   ├── Merchant.js               # Merchant schema + indexes
│   │   └── Transaction.js            # Transaction schema + indexes
│   ├── routes/
│   │   ├── merchantRoutes.js
│   │   └── transactionRoutes.js
│   └── utils/
│       └── logger.js                 # Winston logger
├── tests/
│   └── app.test.js
├── docker-compose.yml
├── Dockerfile
├── .env.example
├── .gitignore
└── package.json
```

---

## Author

**Ashish** · B.Tech CSE · Delhi Technological University  
[GitHub](https://github.com/ashishyadav0787) · [LinkedIn](https://linkedin.com/in/ashish-yadav-ba22871b8)
