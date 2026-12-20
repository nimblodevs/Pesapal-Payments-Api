# PesaPal Payments API

A TypeScript/Node.js API that integrates PesaPal API 3.0 hosted checkout into an Express application. It authenticates with PesaPal, caches access tokens, validates and submits orders, reconciles callbacks and IPNs, checks transaction status, and supports cancellations and refunds.

## Features

- One-time and recurring/subscription checkout orders
- Sandbox and live PesaPal environments
- Zod request validation
- Callback and GET/POST IPN reconciliation
- Transaction-status lookups
- Bearer-protected cancellation and refund actions
- CORS allowlisting, Helmet security headers, proxy trust configuration, and rate limiting
- Test suite covering validation and HTTP behavior

## Requirements

- Node.js 20 or newer
- A PesaPal API 3.0 consumer key and secret
- An HTTPS public base URL for deployed callback/IPN delivery
- An IPN ID registered with PesaPal

## Quick start

```powershell
cd server
npm install
Copy-Item .env.example .env
```

Edit `.env` using the configuration table below, then start the API:

```powershell
npm run dev
```

Register the IPN using the protected HTTP endpoint described below, add its returned `data.ipn_id` to `.env` as `PESAPAL_IPN_ID`, and restart the API before creating payments.

The default server URL is `http://localhost:4000`.

For production:

```powershell
npm run build
npm start
```

Run the automated tests with:

```powershell
npm test
```

## Environment configuration

Copy [`.env.example`](./.env.example) as `.env`. The process exits with a configuration error if required values are missing or invalid.

| Variable | Required | Description |
| --- | --- | --- |
| `PESAPAL_CONSUMER_KEY` | Yes | PesaPal application consumer key |
| `PESAPAL_CONSUMER_SECRET` | Yes | PesaPal application consumer secret |
| `PESAPAL_ENV` | No | `sandbox` (default) or `live` |
| `APP_BASE_URL` | Yes | Public root URL, for example `https://api.example.com` |
| `PESAPAL_IPN_ID` | For payments | ID returned by IPN registration |
| `PAYMENT_ACTIONS_API_KEY` | No | Server-side bearer key of at least 32 characters; enables IPN registration, cancellation, and refund routes |
| `CORS_ORIGIN` | No | Comma-separated frontend origins; default `http://localhost:3000` |
| `TRUST_PROXY_HOPS` | No | Non-negative number of trusted reverse proxies; default `1` |
| `PORT` | No | HTTP port; default `4000` |
| `NODE_ENV` | No | Runtime environment label; default `development` |

The public URLs below are derived from `APP_BASE_URL`:

- Customer callback: `/api/v1/payments/callback`
- PesaPal IPN: `/api/v1/pesapal/ipn`
- Payment result page: `/payment-result`

Keep PesaPal credentials, PesaPal access tokens, and `PAYMENT_ACTIONS_API_KEY` server-side. Use the sandbox environment until live credentials and a production IPN are verified.

## IPN registration

With `APP_BASE_URL`, PesaPal credentials, and `PAYMENT_ACTIONS_API_KEY` configured, start the API and send:

- Method: `POST`
- URL: `http://localhost:4000/api/v1/pesapal/register-ipn`
- Header: `Authorization: Bearer <PAYMENT_ACTIONS_API_KEY>`
- Body: none

For example, from PowerShell:

```powershell
$keyLine = Get-Content .env | Where-Object { $_ -match '^PAYMENT_ACTIONS_API_KEY=' } | Select-Object -First 1
if (-not $keyLine) { throw 'PAYMENT_ACTIONS_API_KEY is missing from .env' }
$apiKey = ($keyLine -split '=', 2)[1].Trim().Trim('"').Trim("'")
$headers = @{ Authorization = "Bearer $apiKey" }
Invoke-RestMethod -Method Post `
  -Uri "http://localhost:4000/api/v1/pesapal/register-ipn" `
  -Headers $headers
```

The server requests a PesaPal access token using its configured consumer key and secret, then uses that token to register `APP_BASE_URL/api/v1/pesapal/ipn` as a GET notification endpoint. The token is cached server-side and is not included in this API's response. A successful response looks like:

```json
{
  "success": true,
  "data": {
    "url": "https://api.example.com/api/v1/pesapal/ipn",
    "ipn_id": "registered-ipn-id",
    "ipn_status": 1
  }
}
```

Copy `data.ipn_id` into `.env` as `PESAPAL_IPN_ID`, then restart the API. Register again if the public URL or PesaPal environment changes. `PAYMENT_ACTIONS_API_KEY` is this service's own caller-authentication key; it is not the PesaPal access token. Do not send a PesaPal access token as the bearer credential to this API or expose it to a browser.

## Retrieve a PesaPal access token

`GET /api/v1/pesapal/access-token`

This protected endpoint requests or reuses the PesaPal access token using the server-configured `PESAPAL_CONSUMER_KEY` and `PESAPAL_CONSUMER_SECRET`. It requires this API's `PAYMENT_ACTIONS_API_KEY` and returns the PesaPal token for trusted server-side integrations:

```powershell
$keyLine = Get-Content .env | Where-Object { $_ -match '^PAYMENT_ACTIONS_API_KEY=' } | Select-Object -First 1
if (-not $keyLine) { throw 'PAYMENT_ACTIONS_API_KEY is missing from .env' }
$apiKey = ($keyLine -split '=', 2)[1].Trim().Trim('"').Trim("'")
$headers = @{ Authorization = "Bearer $apiKey" }
Invoke-RestMethod -Method Get `
  -Uri "http://localhost:4000/api/v1/pesapal/access-token" `
  -Headers $headers
```

Response:

```json
{
  "success": true,
  "data": {
    "access_token": "pesapal-access-token"
  }
}
```

The response is marked `Cache-Control: no-store`. Treat `access_token` as a secret: do not expose this endpoint to browsers or use the PesaPal token as this API's `PAYMENT_ACTIONS_API_KEY`. The token is intended for requests to PesaPal and expires; the API itself caches it server-side.

## Payment flow

1. Create an order with `POST /api/v1/payments/create` or `POST /api/v1/payments/subscriptions`.
2. PesaPal returns `orderTrackingId`, `merchantReference`, and `redirectUrl`.
3. Save both identifiers in your application database and redirect the customer to `redirectUrl`.
4. PesaPal calls the configured IPN and callback URLs.
5. The API queries PesaPal transaction status and verifies the tracking and reference identifiers.
6. Your application independently stores and fulfills the authoritative PesaPal payment result.

This service does not persist orders or transaction results and does not charge or store card details.

## API endpoints

| Method | Path | Authentication | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | None | Service and PesaPal environment health |
| `POST` | `/api/v1/payments/create` | None | Create a one-time or recurring-capable order |
| `POST` | `/api/v1/payments/subscriptions` | None | Create an order that requires an account number |
| `GET` | `/api/v1/payments/:trackingId/status` | None | Read PesaPal transaction status |
| `POST` | `/api/v1/payments/:trackingId/cancel` | Bearer API key | Cancel an eligible order |
| `POST` | `/api/v1/payments/:trackingId/refund` | Bearer API key | Submit a refund request |
| `GET` | `/api/v1/pesapal/access-token` | Bearer API key | Retrieve a PesaPal access token for trusted server-side use |
| `POST` | `/api/v1/pesapal/register-ipn` | Bearer API key | Register the configured IPN URL with PesaPal |
| `GET` | `/api/v1/payments/callback` | PesaPal query parameters | Reconcile and redirect the customer |
| `GET` | `/api/v1/pesapal/ipn` | PesaPal query parameters | Accept registered GET notifications |
| `POST` | `/api/v1/pesapal/ipn` | PesaPal JSON body | Accept separately registered POST notifications |
| `GET` | `/payment-result` | None | Render the callback result page |

All write endpoints accept JSON. Request bodies are limited to 100 KB. The API applies a 100-request-per-15-minute rate limit per resolved client address.

## Create a payment

`POST /api/v1/payments/create`

```json
{
  "id": "invoice-2026-001",
  "currency": "KES",
  "amount": 1250,
  "description": "Invoice 2026-001",
  "redirect_mode": "TOP_WINDOW",
  "branch": "Store Name - HQ",
  "cancellation_url": "https://frontend.example.com/checkout/cancelled",
  "billing_address": {
    "email_address": "buyer@example.com",
    "phone_number": "254700000000",
    "country_code": "KE",
    "first_name": "Amina",
    "middle_name": "",
    "last_name": "Wanjiku",
    "line_1": "Pesapal Limited",
    "line_2": "",
    "city": "Nairobi",
    "state": "NBI",
    "postal_code": 100,
    "zip_code": 100
  }
}
```

Response (`201`):

```json
{
  "success": true,
  "data": {
    "orderTrackingId": "pesapal-tracking-id",
    "merchantReference": "invoice-2026-001",
    "redirectUrl": "https://checkout.pesapal.example/...",
    "message": "..."
  }
}
```

Validation rules:

- `id` is optional; omitted values generate a UUID.
- Merchant references may contain letters, numbers, dashes, underscores, dots, and colons, with a maximum of 50 characters.
- `currency` must contain three letters and is normalized to uppercase.
- `amount` must be finite and greater than zero.
- `description` is required and limited to 100 characters.
- `billing_address` must include an email address or phone number.
- Country codes contain two letters and are normalized to uppercase.
- `state` is limited to three characters.
- Postal and ZIP codes accept non-negative integers or digit-only strings.
- `redirect_mode` accepts `TOP_WINDOW` or `PARENT_WINDOW`; blank values are omitted.
- Blank optional strings are omitted from the PesaPal request.
- `cancellation_url` must use HTTP or HTTPS.

## Recurring and subscription payments

Use `/api/v1/payments/subscriptions` to require `account_number`, or include `account_number` in `/api/v1/payments/create` with an optional schedule:

```json
{
  "currency": "KES",
  "amount": 100,
  "description": "Monthly membership",
  "account_number": "membership-1001",
  "subscription_details": {
    "start_date": "24-01-2027",
    "end_date": "31-12-2027",
    "frequency": "MONTHLY"
  },
  "billing_address": {
    "email_address": "buyer@example.com",
    "country_code": "KE",
    "first_name": "Amina",
    "last_name": "Wanjiku"
  }
}
```

Subscription validation:

- `account_number` is required by `/subscriptions` and may contain up to 50 characters.
- `subscription_details.start_date` and `end_date` use `DD-MM-YYYY`.
- `end_date` must be after `start_date`.
- `frequency` is `DAILY`, `WEEKLY`, `MONTHLY`, or `YEARLY`.
- `subscription_details` requires `account_number`.
- If `subscription_details` is omitted but `account_number` is provided, PesaPal can collect the schedule in checkout.

For recurring IPNs, PesaPal sends `OrderNotificationType=RECURRING`. The API reconciles `OrderMerchantReference` against the account reference in `subscription_transaction_info`, while ordinary notifications reconcile against `merchant_reference`.

## Transaction status

`GET /api/v1/payments/:trackingId/status`

The response contains PesaPal's `GetTransactionStatus` data directly:

```json
{
  "success": true,
  "data": {
    "payment_status_description": "Completed",
    "status_code": 1,
    "amount": 1250,
    "currency": "KES",
    "confirmation_code": "...",
    "merchant_reference": "invoice-2026-001"
  }
}
```

PesaPal's `payment_details_not_found` / `Pending Payment` result is returned as status data rather than an HTTP 502. It does not confirm that the payment is complete.

## Cancel an order

`POST /api/v1/payments/:trackingId/cancel`

This route is available only when `PAYMENT_ACTIONS_API_KEY` is configured. Send this service's bearer key (not a PesaPal access token):

```powershell
$keyLine = Get-Content .env | Where-Object { $_ -match '^PAYMENT_ACTIONS_API_KEY=' } | Select-Object -First 1
if (-not $keyLine) { throw 'PAYMENT_ACTIONS_API_KEY is missing from .env' }
$apiKey = ($keyLine -split '=', 2)[1].Trim().Trim('"').Trim("'")
$headers = @{ Authorization = "Bearer $apiKey" }
Invoke-RestMethod -Method Post -Uri "http://localhost:4000/api/v1/payments/TRACKING_ID/cancel" -Headers $headers
```

PesaPal only permits cancellation of eligible pending or failed orders. Completed orders cannot be cancelled.

## Refund an order

`POST /api/v1/payments/:trackingId/refund`

```json
{
  "amount": 50,
  "username": "billing-operator",
  "remarks": "Service not provided"
}
```

Send the same bearer header used for cancellation. The API:

1. Retrieves the transaction status.
2. Requires `payment_status_description` to be `Completed`.
3. Requires PesaPal to return a confirmation code.
4. Rejects amounts greater than the amount paid.
5. Submits the confirmation code and refund details to PesaPal.

A successful HTTP response means PesaPal accepted the refund request. It does not mean the funds have already been returned.

## Callback and IPN reconciliation

The callback expects:

- `OrderTrackingId`
- `OrderMerchantReference`

It calls PesaPal transaction status, verifies the reference, and redirects with HTTP 303 to `/payment-result` with `orderTrackingId`, `merchantReference`, `paymentStatus`, and `statusCode` query parameters. The HTML result page escapes all displayed callback values.

IPNs accept the following PesaPal fields:

- `OrderNotificationType`
- `OrderTrackingId`
- `OrderMerchantReference`

A successful reconciliation returns the notification fields plus `"status": 200`. Processing failures return the available notification fields plus `"status": 500`.

Because IPNs can be retried, consumers should process reconciled results idempotently and persist the authoritative status themselves.

## Security and operational behavior

- PesaPal access tokens are cached until 30 seconds before expiry and reused across requests.
- PesaPal and HTTP request failures are mapped to API errors rather than exposing raw provider responses.
- Request and response logs redact secrets, authorization, billing address data, redirect URLs, account references, confirmation codes, usernames, and refund remarks.
- Helmet adds security headers and CORS is restricted by `CORS_ORIGIN`.
- `TRUST_PROXY_HOPS` controls the trusted proxy chain used for rate limiting and forwarded IP handling.
- JSON request payloads are limited to 100 KB.
- Unknown routes return HTTP 404.
- Zod validation failures return HTTP 400 with field paths and messages.
- Missing PesaPal configuration can cause startup errors or an HTTP 503 from payment creation.

## Project structure

```text
src/
  app.ts                         Express middleware and routes
  config.ts                      Environment and derived URL configuration
  errors.ts                      HTTP and PesaPal error types
  server.ts                      HTTP server and shutdown handling
  validation.test.ts             Unit and HTTP integration tests
  pesapalApi/
    controllers/                 Health, payment, callback, and IPN handlers
    middleware/                  Payment action bearer authentication
    pesapal/
      client.ts                  PesaPal API and token client
      types.ts                   PesaPal request/response types
    routes/routes.ts             Route definitions
    schemas/payment.schema.ts    Zod validation schemas
    services/payment.service.ts  Payment orchestration and reconciliation
```

## PesaPal API references

- [API 3.0 reference](https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/api-reference)
- [Authentication](https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/authentication)
- [Register IPN URL](https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/registeripnurl)
- [Submit order request](https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/submitorderrequest)
- [Get transaction status](https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/gettransactionstatus)
- [Recurring payments](https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/recurringpayments)
- [Refund request](https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/refund-request)
- [Order cancellation](https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/order-cancellation-api)
