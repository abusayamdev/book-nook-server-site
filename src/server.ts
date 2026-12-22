import { createApp } from "./app.js"
import { getEnv } from "./config/env.js"
import { closeDb, connectDb } from "./db/mongo.js"

async function main(): Promise<void> {
  const env = getEnv()
  await connectDb()

  const app = createApp()
  const server = app.listen(env.PORT, () => {
    console.log(`[api] BookNook API listening on http://localhost:${env.PORT}`)
  })

  const shutdown = async (signal: string) => {
    console.log(`[api] ${signal} received, shutting down…`)
    server.close(async () => {
      await closeDb()
      process.exit(0)
    })
  }

  process.on("SIGINT", () => void shutdown("SIGINT"))
  process.on("SIGTERM", () => void shutdown("SIGTERM"))
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : "Unknown startup error"
  console.error(`[api] failed to start: ${message}`)
  process.exit(1)
})
