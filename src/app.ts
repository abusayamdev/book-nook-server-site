import cors from "cors"
import express, { type Express } from "express"

import { getEnv } from "./config/env.js"
import { errorHandler, notFoundHandler, sendSuccess } from "./lib/errors.js"
import bookRouter from "./routes/book.routes.js"
import borrowRouter from "./routes/borrow.routes.js"

export function createApp(): Express {
  const env = getEnv()
  const app = express()

  app.disable("x-powered-by")
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  )
  app.use(express.json({ limit: "100kb" }))

  app.get("/health", (_req, res) => {
    sendSuccess(res, 200, "ok", { status: "ok" })
  })

  app.use("/books", bookRouter)
  app.use("/borrows", borrowRouter)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
