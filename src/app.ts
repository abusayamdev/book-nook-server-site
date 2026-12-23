import cors from "cors"
import express, { type Express } from "express"

import { normalizeOrigin } from "./config/env.js"
import { connectDb } from "./db/mongo.js"
import { errorHandler, notFoundHandler, sendSuccess } from "./lib/errors.js"
import bookRouter from "./routes/book.routes.js"
import borrowRouter from "./routes/borrow.routes.js"

export function createApp(): Express {
  // Same default as config/env.ts, read without validating the whole env so
  // importing the default app (e.g. Vercel build-time route introspection)
  // does not require runtime secrets to be present yet. getEnv() still
  // validates everything when the server starts / the first DB call runs.
  const frontendUrl = normalizeOrigin(
    process.env.FRONTEND_URL ?? "http://localhost:3000"
  )
  const app = express()

  app.disable("x-powered-by")
  app.use(
    cors({
      origin: frontendUrl,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  )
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
