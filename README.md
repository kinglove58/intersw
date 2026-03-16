# Instant Invoice + Interswitch WebPay Demo

A security-first payment demo showing how to initialize a WebPay transaction on the backend, compute the Interswitch SHA-512 hash server-side, and verify payment status through transaction inquiry before confirming success.

## Folder structure

```
inter/
├─ public/
│  └─ index.html
├─ src/
│  └─ server.js
├─ .env.example
├─ .gitignore
├─ package.json
└─ README.md
```

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create environment file:
   ```bash
   copy .env.example .env
   ```
3. Update `.env` values (especially `MAC_KEY` and inquiry credentials).
4. Start app:
   ```bash
   npm start
   ```
5. Open `http://localhost:3000`.

## Required security behavior implemented

- `POST /initialize-payment`
  - Generates a unique `transaction_id` (UUID).
  - Computes SHA-512 hash on the server using:
    - `transaction_id + product_id + pay_item_id + amount + redirect_url + MAC_KEY`
  - Returns only the transaction payload needed by the checkout script.
- `GET /callback`
  - Receives redirect from checkout.
  - Calls backend `verifyTransactionStatus()` which requests Interswitch transaction inquiry API.
  - Displays success/failure strictly from inquiry result.

## Data flow

1. Client loads invoice page and clicks **Pay Now**.
2. Browser calls `POST /initialize-payment`.
3. Server generates UUID + computes hash with secret `MAC_KEY` from `.env`.
4. Browser receives non-secret fields and opens Interswitch WebPay modal.
5. Interswitch redirects user to `/callback` with transaction reference.
6. Server calls transaction inquiry API to verify payment status.
7. Server renders **Success** or **Failure/Pending** based on inquiry response.

## Error handling

- Initialization errors return structured JSON with HTTP `500`.
- Callback verification failures return `502` (or mock demo success if `MOCK_INQUIRY_FALLBACK=true`).
- Frontend shows clear status text for initialization or checkout-library failures.

## Notes

- This is a demo integration template. Use actual Interswitch endpoints and credentials for production.
- Do not expose `MAC_KEY` or server credentials to the frontend.
