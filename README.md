# Expense Tracking

A personal expense tracker that brings money from several banks, cards, e-wallets and cash into one place.

- Wallets in different currencies, with manual entry of transactions
- Statement import from CSV, XLSX and PDF (PrivatBank, Revolut, Wise or your own column mapping)
- Monobank connection through its personal API
- Categories assigned by MCC code and merchant rules, optionally by Gemini
- Split purchases, refunds and transfers between your own wallets
- Analytics in a chosen display currency (NBU and Monobank rates)
- Interface in Ukrainian and English, light and dark themes

**Stack:** Node.js, TypeScript, Fastify, Drizzle ORM, PostgreSQL, Redis and BullMQ in `backend/`; React, Vite and Tailwind CSS in `frontend/`.

## Requirements

- Docker with Docker Compose
- Node.js 22 or newer (only for development; CI uses 24)

## Configuration

Copy the root example file and set `JWT_ACCESS_SECRET`:

```sh
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Never commit `.env` files.

## Run with Docker

```sh
docker compose --profile app up -d --build
```

This starts PostgreSQL and Redis, applies the database migrations, then starts the API, the background worker and the web app. Open <http://localhost:8080> (change the port with `APP_PORT`).

## Run for development

Start PostgreSQL and Redis only:

```sh
docker compose up -d
```

Backend:

```sh
cd backend
cp .env.example .env   # set JWT_ACCESS_SECRET
npm ci
npm run db:migrate
npm run dev            # API on http://127.0.0.1:3000, API docs on /docs
```

In a second terminal, start the worker. It handles background jobs such as imports and sending mail:

```sh
cd backend
npm run worker:dev
```

Frontend, in a third terminal:

```sh
cd frontend
cp .env.example .env
npm ci
npm run dev            # http://127.0.0.1:5173
```

`VITE_MOCKS=true` in `frontend/.env` turns on MSW mocks. They cover only session refresh, the profile and the wallet list, so most screens still need the backend.

## Optional integrations

With Docker, set these in the root `.env`; in development, in `backend/.env`. The `.env.example` files describe each variable.

| Feature | Variables | Without them |
| --- | --- | --- |
| Monobank | `MONOBANK_TOKEN_KEYS`, `MONOBANK_MODE` | Off |
| Monobank webhooks | `PUBLIC_BASE_URL` (public HTTPS address) | Statements are fetched on a schedule and on request |
| Gemini categorization | `GEMINI_API_KEY` | Only MCC codes and merchant rules are used |
| Confirmation emails (Resend) | `RESEND_API_KEY`, `MAIL_FROM` | Registration needs no code |

`MONOBANK_TOKEN_KEYS` encrypts the stored bank tokens. Generate it with:

```sh
node -e "console.log('1:' + require('node:crypto').randomBytes(32).toString('base64'))"
```

With Docker, `MONOBANK_MODE` must be `live`. In development it defaults to `fake`, which never calls the bank and accepts any token starting with `fake-`.

## Checks

Run inside `backend/` or `frontend/`:

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

The backend also has `npm run test:integration`, which needs the PostgreSQL and Redis containers.
