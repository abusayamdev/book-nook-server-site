import cors from "cors"
import express, { type Express } from "express"

import {
  DEFAULT_PRODUCTION_CLIENT_ORIGIN,
  normalizeOrigin,
} from "./config/env.js"
import { connectDb } from "./db/mongo.js"
import { errorHandler, notFoundHandler, sendSuccess } from "./lib/errors.js"
import bookRouter from "./routes/book.routes.js"
import borrowRouter from "./routes/borrow.routes.js"

export function createApp(): Express {
  // Allowed browser origins: FRONTEND_URL (one origin or comma-separated) plus
  // built-in dev + deployed Vercel client origins, so a missing/older env value
  // never breaks the live frontend. Read directly (same defaults as
  // config/env.ts) so importing the default app at build time needs no env.
  const configuredOrigins = (process.env.FRONTEND_URL ?? "")
    .split(",")
    .map((origin) => normalizeOrigin(origin))
    .filter(Boolean)
  const allowedOrigins = new Set([
    ...configuredOrigins,
    "http://localhost:3000",
    DEFAULT_PRODUCTION_CLIENT_ORIGIN,
    // Previous Vercel client deployment, kept for backwards compatibility.
    "https://book-nook-client-side-ten.vercel.app",
  ])
  const app = express()

  app.disable("x-powered-by")
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, false)
        const ok = allowedOrigins.has(normalizeOrigin(origin))
        callback(null, ok ? origin : false)
      },
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  )
  // Answer CORS preflights before auth/JSON parsing or the lazy DB connect
  // (cors already added the headers for allowed origins above).
  app.use((req, res, next) => {
    if (req.method === "OPTIONS") {
      res.status(204).end()
      return
    }
    next()
  })
  app.use(express.json({ limit: "100kb" }))

  app.get("/health", (_req, res) => {
    sendSuccess(res, 200, "ok", { status: "ok" })
  })

  // Serverless environments (e.g. Vercel) have no long-lived startup hook, so
  // make sure MongoDB is connected before any data route runs. connectDb() is
  // cached (and deduplicates concurrent calls), so this is a no-op once ready.
  // /health stays dependency-free for liveness checks.
  app.use(async (_req, _res, next) => {
    try {
      await connectDb()
      next()
    } catch (err) {
      next(err)
    }
  })

  app.use("/books", bookRouter)
  app.use("/borrows", borrowRouter)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}

/**
 * Default export used by Vercel's zero-config Express backend detection
 * (src/app.ts is a recognised entry file). Local development uses
 * src/server.ts, which imports this app and calls app.listen().
 */
const app = createApp()

export default app
