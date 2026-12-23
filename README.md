# BookNook — API (Express + TypeScript + MongoDB)

REST API for **BookNook**, a small online community library. It serves the book catalogue, administers ownership rules for books and handles borrowing / returning of physical copies with atomic MongoDB updates.

## Links

| | |
|---|---|
| **Server API repository (this repo)** | <https://github.com/abusayamdev/book-nook-server-site> |
| **Deployed API (Vercel)** | <https://book-nook-server-site.vercel.app/> |
| **Client repository** | <https://github.com/abusayamdev/book-nook-client-side> |
| **Live site (Vercel)** | <https://book-nook-client-side-three.vercel.app/> |

Authentication (Better Auth + MongoDB adapter) lives in the Next.js client. This API is stateless: it verifies the short-lived **JWT** issued by Better Auth against the auth server's **JWKS** using `jose`, and takes the user id from the token's `sub`.

## Tech stack

- **Node.js 20+** (tested with Node 24), TypeScript, ESM
- **Express 5** with `cors`, `express.json({ limit: "100kb" })`
- **MongoDB** native driver v7 (MongoDB Atlas replica set in production)
- **jose** for remote JWKS verification (`createRemoteJWKSet` + `jwtVerify`)
- **zod** for request/query validation
- **dotenv** for environment configuration

## Getting started

### Prerequisites

- Node.js 20+ and npm
- The BookNook client (`web/`) running with Better Auth configured (same MongoDB database)
- A MongoDB database (Atlas recommended).

### Install & run

```bash
git clone https://github.com/abusayamdev/book-nook-server-site.git
cd book-nook-server-site
npm install
cp .env.example .env        # then fill in real values
npm run dev                 # tsx watch src/server.ts  (http://localhost:5000)
```

Production-style run:

```bash
npm run build               # tsc -> dist/
npm start                   # node dist/server.js
npm run typecheck           # tsc --noEmit
```

Health check: `GET http://localhost:5000/health` →

```json
{ "success": true, "message": "ok", "data": { "status": "ok" } }
```

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start with `tsx watch` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled server (`dist/server.js`) |
| `npm run typecheck` | Type-check without emitting |

## Environment variables

Copy `.env.example` to `.env`; never commit `.env`.

| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | No | `development` | `development`, `production` or `test` |
| `PORT` | No | `5000` | HTTP port for the long-running server (Render injects its own `PORT`; not needed on Vercel) |
| `MONGODB_URI` | Yes | — | MongoDB connection string (same database as the client's Better Auth) |
| `DB_NAME` | No | `booknook` | Database name |
| `FRONTEND_URL` | No | `http://localhost:3000` (on Vercel: the live client origin) | Client origin(s) allowed by CORS (credentials enabled). May be comma-separated. Built-in fallbacks always allow `http://localhost:3000` and the deployed Vercel client origin(s). |
| `BETTER_AUTH_URL` | No | `http://localhost:3000` (on Vercel: the live client origin) | Public origin of the Next.js app hosting Better Auth. The JWKS URL is `${BETTER_AUTH_URL}/api/auth/jwks`; also the default JWT issuer and audience |
| `JWT_ISSUER` | No | `BETTER_AUTH_URL` | Expected JWT `iss` |
| `JWT_AUDIENCE` | No | `BETTER_AUTH_URL` | Expected JWT `aud` |
| `BORROW_PERIOD_DAYS` | No | `14` | Loan period; `dueDate = borrowedAt + BORROW_PERIOD_DAYS` |

> Keep `BETTER_AUTH_URL` identical in the client and API deployments. Changing the auth domain invalidates the issuer/audience/JWKS contract until both sides are updated. Trailing slashes are normalized automatically. When running on Vercel (`VERCEL=1`), both `FRONTEND_URL` and `BETTER_AUTH_URL` default to the deployed client origin, so the API works even before those two optional variables are added.

## Database setup

The collections are created by the apps on first use: `books`, `borrows` (this API) and Better Auth's collections (`user`, `session`, `account`, `verification`, `jwks`) in the client.

No manual index setup is required: `ensureIndexes()` in `src/db/mongo.ts` runs automatically on the first `connectDb()` (startup or first request on serverless) and creates:

```js
// books
{ createdBy: 1, createdAt: -1 }
{ category: 1, createdAt: -1 }
{ title: "text", author: "text", category: "text" }  // name: "books_text" (catalogue search)

// borrows
{ userId: 1, bookId: 1 }   // name: "uniq_active_borrow_per_user_book",
                           // unique, partialFilterExpression: { returnedAt: null }
{ userId: 1, status: 1, borrowedAt: -1 }
{ bookId: 1, returnedAt: 1 }
```

> The partial unique borrow index is load-bearing for race-safe duplicate prevention: 5 parallel borrows by the same user for the same book yield exactly one active borrow. If you created an older non-partial unique index on `{ userId, bookId }`, drop it first so returned copies can be borrowed again.

## Authentication & authorization

1. The client signs the user in with Better Auth and calls `GET /api/auth/token` (via `authClient.token()`) to get a short-lived JWT (15 min, payload `{ id }`; `sub` = user id).
2. The client sends that token on every protected request: `Authorization: Bearer <JWT>`.
3. This API verifies the token cryptographically with `jose` against `GET ${BETTER_AUTH_URL}/api/auth/jwks`, checking issuer, audience, expiry and the `sub` claim. It never receives or reads the browser's session cookie.
4. **Errors:**
   - missing / malformed / invalid / expired token → `401 UNAUTHENTICATED`
   - JWKS unreachable or timed out → `503 SERVICE_UNAVAILABLE` (fail closed, never treat an unverifiable token as valid)
   - authenticated but not the resource owner → `403 FORBIDDEN` (books)
   - borrow record belonging to another user, or missing → `404 NOT_FOUND` (anti-enumeration)
5. Identity (`userId`, `userEmail`, owner name) always comes from the verified token / user record — never from the request body.

Middleware: `requireAuth` protects mutations and `/borrows`; `optionalAuth` lets `GET /books` stay public while supporting `?createdBy=me` (which returns `401` if no valid token is supplied).

## Response envelope

Every response (success or failure) uses one JSON envelope:

```jsonc
// Success
{ "success": true, "message": "Book created", "data": { /* ... */ } }

// Error
{
  "success": false,
  "message": "Validation failed",
  "error": { "code": "VALIDATION_ERROR", "details": { "title": "Title is required" } }
}
```

`details` is optional and maps field names to messages (used by the client to show inline form errors). Inputs are validated with zod; unknown fields in book payloads are rejected (`.strict()`).

## Endpoints

Base URL has no path prefix (`https://<api-domain>/books`, `/borrows`, `/health`).

### Books

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/books` | Public; Bearer needed for `createdBy=me` | List / search the catalogue |
| `GET` | `/books/:id` | Public | Get one book by 24-hex id |
| `POST` | `/books` | Bearer JWT | Create a book (owner from token) |
| `PATCH` | `/books/:id` | Bearer JWT, owner | Update fields of a book |
| `DELETE` | `/books/:id` | Bearer JWT, owner | Delete a book (only when no copies are on loan) |

**`GET /books` query parameters**

| Param | Values | Default | Notes |
|---|---|---|---|
| `search` | string (≤ 100) | — | MongoDB `$text` search over title / author / category / description |
| `category` | `Fiction`, `Science`, `History`, `Kids`, `Others` | — | Exact match |
| `available` | `true` / `false` | — | `true`: `availableCopies > 0`; `false`: `availableCopies = 0` |
| `createdBy` | `me` or a user id | — | `me` scopes to the caller (requires valid Bearer token) |
| `sort` | `newest`, `oldest`, `title_asc`, `title_desc` | `newest` | Server-side sort |
| `page` | integer ≥ 1 | `1` | |
| `limit` | integer 1–50 | `12` | |

Response `data`: `{ items: Book[], pagination: { page, limit, total, totalPages } }`.

**`POST /books` body** (strict):

```json
{
  "title": "The Alchemist",
  "author": "Paulo Coelho",
  "category": "Fiction",
  "totalCopies": 2,
  "description": "A short description…",
  "image": "https://i.ibb.co/…/cover.jpg"
}
```

- `title` (1–200) and `author` (1–120) are required; `category` is one of the fixed enum; `totalCopies` is an integer ≥ 1 (default 1).
- `image` is an optional URL (≤ 2048) or `null`; image files themselves are uploaded by the client's `/api/uploads/image` endpoint — this API stores only URLs.
- `description` (≤ 2000, default `""`), `publishedYear` (1450–current year or `null`).
- The server sets `createdBy` (from JWT `sub`), `createdByName` (snapshot of the user's name), `availableCopies = totalCopies`, timestamps.
- Response: `201` with the created book.

**`PATCH /books/:id` body:** any of the create fields, all optional.

- Only the owner may update (`403 FORBIDDEN` otherwise).
- `image: null` clears the cover; omitting `image` leaves it unchanged.
- Lowering `totalCopies` below the number of active borrows → `409 TOTAL_COPIES_BELOW_ACTIVE_BORROWS`.
- Availability is recomputed atomically when copies change; a concurrent modification returns `409 BOOK_UPDATE_CONFLICT` (retry).
- Response: `200` with the updated book.

**`DELETE /books/:id`:** owner only. While any copy is borrowed → `409 BOOK_HAS_ACTIVE_BORROWS` and the book is kept. Response `200 { id }`.

### Borrows

All borrow routes require a valid Bearer JWT. Records are always scoped to the token's user; a user never sees or modifies another user's borrows.

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/borrows` | Bearer JWT | Borrow one available copy |
| `GET` | `/borrows` | Bearer JWT | List only the caller's borrows |
| `DELETE` | `/borrows/:id` | Bearer JWT, borrower | Return a book (keeps the record as history) |

**`POST /borrows` body:** `{ "bookId": "<24-hex id>" }`

- Atomically claims one copy (`availableCopies > 0`, `$inc: -1`) and inserts a borrow with `status: "borrowed"`, `borrowedAt = now`, `dueDate = now + BORROW_PERIOD_DAYS`.
- Snapshots `bookTitle`, `bookImage` and `userEmail` at borrow time so history stays accurate even if the book changes later.
- Errors: `404 NOT_FOUND` (book missing), `409 BOOK_OWNED_BY_USER` (owner cannot borrow own book), `409 ALREADY_BORROWED` (same user already has an active borrow for this book), `409 BOOK_NOT_AVAILABLE` (no copies left). The partial unique index is the final guard for concurrent requests; failed inserts compensate by releasing the claimed copy.
- Response: `201` with the borrow.

**`GET /borrows` query parameters**

| Param | Values | Default | Notes |
|---|---|---|---|
| `status` | `active`, `returned`, `all` | `all` | `active` = `returnedAt: null`; `returned` = `status: "returned"` |
| `page` | integer ≥ 1 | `1` | |
| `limit` | integer 1–50 | `12` | Active sorted by soonest `dueDate`; others newest `borrowedAt` first |

Response `data`: `{ items: Borrow[], pagination: { page, limit, total, totalPages } }`.

**`DELETE /borrows/:id`** (semantic **return**, never a hard delete):

- Atomically marks the caller's active borrow as `status: "returned"` with `returnedAt = now`, then releases one copy (`availableCopies` is incremented up to `totalCopies` using a guarded pipeline update).
- Returning twice → `409 ALREADY_RETURNED`; another user's / missing record → `404 NOT_FOUND`.
- After returning, the same user may borrow the same book again.
- Response: `200` with the closed borrow.

### DTO shapes

```ts
type BookDTO = {
  id: string; title: string; author: string; category: string;
  image: string | null; description: string; publishedYear: number | null;
  totalCopies: number; availableCopies: number; isAvailable: boolean;
  createdBy: string; createdByName: string; createdAt: string; updatedAt: string;
};

type BorrowDTO = {
  id: string; bookId: string; bookTitle: string; bookImage: string | null;
  userId: string; userEmail: string;
  borrowedAt: string; dueDate: string; returnedAt: string | null;
  status: "borrowed" | "returned"; isOverdue: boolean;
  createdAt: string; updatedAt: string;
};
```

Derived values: `isAvailable = availableCopies > 0`, `isOverdue = status === "borrowed" && dueDate < now`; invariant `availableCopies = totalCopies - active borrows` (always between `0` and `totalCopies`).

## Error codes

| HTTP | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Invalid body/query; `details` maps fields to messages |
| 400 | `INVALID_ID` | Path id is not a valid 24-hex ObjectId |
| 401 | `UNAUTHENTICATED` | Missing, malformed, expired or wrongly signed token |
| 403 | `FORBIDDEN` | Authenticated, but not the owner of the book |
| 404 | `NOT_FOUND` | Book / borrow / route not found (also used for other users' borrows) |
| 409 | `ALREADY_BORROWED` | User already holds an active borrow of the same book |
| 409 | `BOOK_NOT_AVAILABLE` | No available copies |
| 409 | `BOOK_OWNED_BY_USER` | Owner tried to borrow their own book |
| 409 | `ALREADY_RETURNED` | Borrow was already returned |
| 409 | `BOOK_HAS_ACTIVE_BORROWS` | Deleting a book that still has copies on loan |
| 409 | `TOTAL_COPIES_BELOW_ACTIVE_BORROWS` | New `totalCopies` is lower than active borrows |
| 409 | `BOOK_UPDATE_CONFLICT` | Concurrent modification; retry the request |
| 503 | `SERVICE_UNAVAILABLE` | JWKS could not be fetched / timed out (fail closed) |
| 500 | `INTERNAL_ERROR` | Unexpected server error (details are logged server-side only) |

## Project structure

```text
src/
├─ server.ts                 # Long-running entrypoint (local / Render): connect DB, listen, graceful shutdown
├─ app.ts                    # Express app factory + default export (Vercel): CORS, JSON, /health, lazy DB connect, routers, error handlers
├─ config/env.ts             # zod-validated env config + JWT/JWKS helpers
├─ db/mongo.ts               # MongoClient + cached/deduplicated connectDb() + automatic index setup
├─ middleware/auth.ts        # requireAuth / optionalAuth (Bearer JWT via remote JWKS)
├─ routes/
│  ├─ book.routes.ts         # /books endpoints + query parsing
│  └─ borrow.routes.ts        # /borrows endpoints + query parsing
├─ schemas/
│  ├─ book.schema.ts         # createBookSchema / updateBookSchema, category enum
│  └─ borrow.schema.ts       # createBorrowSchema, ObjectId schema
├─ services/
│  ├─ book.service.ts        # business rules, ownership, availability invariants
│  ├─ borrow.service.ts      # borrow / return / list with snapshots + overdue derivation
│  └─ user.service.ts        # user snapshot (name/email) for borrows
├─ repositories/             # MongoDB queries and atomic updates
│  ├─ book.repository.ts     # claim / release copy, delete-if-idle, list/filter/sort
│  └─ borrow.repository.ts   # insert / close / list borrows
└─ lib/                      # response envelope, AppError helpers, zod parse helper
```

## Security notes

- CORS allows only an explicit allow-list (`FRONTEND_URL` entries + built-in `http://localhost:3000` and the deployed Vercel client origins) with `credentials: true`, methods `GET, POST, PATCH, DELETE, OPTIONS` and allowed headers `Content-Type, Authorization` (never `*`).
- Request bodies are limited to `100kb`; `x-powered-by` is disabled.
- The error handler hides internal/stack details from clients and logs only server-side messages (never tokens or secrets).
- Owner/borrower checks are enforced in the API, not just hidden in the UI — direct calls by non-owners return `403` (books) or `404` (borrows).
- Ownership and availability mutations use atomic single-document updates, so availability stays truthful under concurrent borrows/returns.

## Deployment (Vercel or Render + MongoDB Atlas)

The API is deployed on Vercel at <https://book-nook-server-site.vercel.app/> and the client is live at <https://book-nook-client-side-three.vercel.app/>. `GET /health` and `GET /books` respond 200 on the deployed API; `/borrows` and `/books?createdBy=me` correctly answer 401 without a token.

The repo is ready for either platform:

- `src/app.ts` default-exports the Express app (`export default app`), which Vercel's zero-config Express integration detects automatically as a single Vercel Function. `/health` works without the database; every data route lazily runs `connectDb()` (cached, deduplicates concurrent connects) since serverless functions have no long-lived startup hook.
- Build-time tooling (`typescript`, `@types/node`, `@types/express`, `@types/cors`) is listed in `dependencies` so production installs always have the type definitions during `npm run build`.
- `tsconfig.json` sets `"typeRoots": ["./node_modules/@types"]`. Vercel's Node builder drives TypeScript 7's native compiler with a temporary tsconfig in the OS temp directory; without explicit `typeRoots` it cannot locate `@types/node` and fails with `TS2688` ([vercel/vercel#17846](https://github.com/vercel/vercel/issues/17846)). `tsc --noEmit` still passes locally with this setting.
- `src/server.ts` (`npm start`) remains the normal long-running server for Render or local use.

### Option A — Vercel (zero-config Express)

1. Create the Atlas database (replica set); keep the same database as the client's Better Auth. Under **Atlas → Network Access**, allow your Vercel deployments (Vercel Functions use dynamic IPs, so typically `0.0.0.0/0` restricted by the DB user's privileges).
2. **Import this repo on Vercel** and use the auto-detected **Express** framework (no output directory / rewrites needed; `vercel.json` is not required). If the project was created earlier with another preset, set **Framework Preset → Express** in Project Settings.
3. Add Vercel **Environment Variables**:
   - `MONGODB_URI` = Atlas connection string
   - `DB_NAME=booknook`
   - `FRONTEND_URL=https://book-nook-client-side-three.vercel.app`
   - `BETTER_AUTH_URL=https://book-nook-client-side-three.vercel.app` (auth lives in the Next.js client; used for JWKS + JWT issuer/audience)
   - optional `JWT_ISSUER`, `JWT_AUDIENCE` (default to `BETTER_AUTH_URL`), `BORROW_PERIOD_DAYS=14`
   - `NODE_ENV=production` (`PORT` is not needed on Vercel)
4. Deploy and verify:
   - `GET https://book-nook-server-site.vercel.app/health` → 200 `{ "success": true, "data": { "status": "ok" } }`
   - `GET https://book-nook-server-site.vercel.app/books` → 200 with the catalogue
   - If responses carry `Access-Control-Allow-Origin: http://localhost:3000`, `FRONTEND_URL` / `BETTER_AUTH_URL` are still missing in Vercel — add them and redeploy.
5. In the **client's Vercel project**, set `NEXT_PUBLIC_API_URL=https://book-nook-server-site.vercel.app` (plus `MONGODB_URI`, `DB_NAME`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=https://book-nook-client-side-three.vercel.app`, optional `IMGBB_API_KEY`), then **redeploy** the client (the URL is inlined at build time).
6. Smoke-test the live site: register → login → add book → borrow → return.

### Option B — Render Web Service

1. Create the Atlas database (replica set) and the indexes listed in [Database setup](#database-setup). Keep the same database as the client's Better Auth.
2. Create a **Render Web Service** from this repository:
   - Build command: `npm install && npm run build`
   - Start command: `npm start`
   - Health check path: `/health`
3. Environment variables on Render:
   - `NODE_ENV=production`
   - `PORT` is injected by Render
   - `MONGODB_URI` = Atlas connection string
   - `DB_NAME=booknook`
   - `FRONTEND_URL=https://book-nook-client-side-three.vercel.app`
   - `BETTER_AUTH_URL=https://book-nook-client-side-three.vercel.app` (auth lives in the Next.js client)
   - optional `JWT_ISSUER`, `JWT_AUDIENCE` (default to `BETTER_AUTH_URL`), `BORROW_PERIOD_DAYS=14`
4. Verify the deployed API: `GET https://<api-domain>/health` and `GET https://<api-domain>/books`.
5. In the **Vercel client project**, set `NEXT_PUBLIC_API_URL=https://<api-domain>` (plus `MONGODB_URI`, `DB_NAME`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=https://book-nook-client-side-three.vercel.app`, optional `IMGBB_API_KEY`), then **redeploy** the client (the URL is inlined at build time).
6. Smoke-test the live site: register → login → add book → borrow → return.

Troubleshooting quick checks:

- Browser CORS error → `FRONTEND_URL` must exactly match the client origin (scheme + host, no trailing slash mismatch).
- `401` on every authenticated call → `BETTER_AUTH_URL` / issuer / audience / JWKS base URL mismatch, or the client is pointing at a different auth origin.
- `503 SERVICE_UNAVAILABLE` → the API could not fetch JWKS from `${BETTER_AUTH_URL}/api/auth/jwks`; check `BETTER_AUTH_URL` and that the client is reachable from Render.
- Availability mismatch → make sure the partial unique index exists and that no manual DB edits bypassed the API.
