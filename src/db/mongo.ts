import { MongoClient, type Db } from "mongodb"

import { getEnv } from "../config/env.js"

let client: MongoClient | null = null
let database: Db | null = null

async function ensureIndexes(db: Db): Promise<void> {
  const books = db.collection("books")
  await Promise.all([
    books.createIndex({ createdBy: 1, createdAt: -1 }),
    books.createIndex({ category: 1, createdAt: -1 }),
    books.createIndex(
      { title: "text", author: "text", category: "text" },
      { name: "books_text" }
    ),
  ])

  const borrows = db.collection("borrows")
  await Promise.all([
    // Load-bearing: at most one ACTIVE borrow per (user, book) — enforced by MongoDB.
    borrows.createIndex(
      { userId: 1, bookId: 1 },
      {
        name: "uniq_active_borrow_per_user_book",
        unique: true,
        partialFilterExpression: { returnedAt: null },
      }
    ),
    borrows.createIndex({ userId: 1, status: 1, borrowedAt: -1 }),
    borrows.createIndex({ bookId: 1, returnedAt: 1 }),
  ])
}

export async function connectDb(): Promise<Db> {
  if (database) return database
  const env = getEnv()
  client = new MongoClient(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 60000,
    connectTimeoutMS: 60000,
  })
  await client.connect()
  database = client.db(env.DB_NAME)
  await ensureIndexes(database)
  return database
}

export function getDb(): Db {
  if (!database) {
    throw new Error("Database not connected. Call connectDb() during startup first.")
  }
  return database
}

export async function closeDb(): Promise<void> {
  await client?.close()
  client = null
  database = null
}
