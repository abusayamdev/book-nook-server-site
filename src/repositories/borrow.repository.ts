import { ObjectId, type Collection } from "mongodb"

import { getDb } from "../db/mongo.js"

export type BorrowStatus = "borrowed" | "returned"

export interface BorrowDoc {
  _id: ObjectId
  bookId: ObjectId
  bookTitle: string
  bookImage: string | null
  userId: string
  userEmail: string
  borrowedAt: Date
  dueDate: Date
  returnedAt: Date | null
  status: BorrowStatus
  createdAt: Date
  updatedAt: Date
}

function borrows(): Collection<BorrowDoc> {
  return getDb().collection<BorrowDoc>("borrows")
}

export async function findBorrowById(id: ObjectId): Promise<BorrowDoc | null> {
  return borrows().findOne({ _id: id })
}

export async function findActiveBorrow(
  userId: string,
  bookId: ObjectId
): Promise<BorrowDoc | null> {
  return borrows().findOne({ userId, bookId, returnedAt: null })
}

export async function countActiveBorrows(bookId: ObjectId): Promise<number> {
  return borrows().countDocuments({ bookId, returnedAt: null })
}

export async function insertBorrow(doc: Omit<BorrowDoc, "_id">): Promise<BorrowDoc> {
  const result = await borrows().insertOne(doc as BorrowDoc)
  return { ...doc, _id: result.insertedId }
}

/** Atomically mark returned. Returns null when missing / not owned / already returned. */
export async function closeBorrow(
  id: ObjectId,
  userId: string,
  now: Date
): Promise<BorrowDoc | null> {
  return borrows().findOneAndUpdate(
    { _id: id, userId, returnedAt: null },
    { $set: { returnedAt: now, status: "returned" as BorrowStatus, updatedAt: now } },
    { returnDocument: "after" }
  )
}

export async function listBorrowsByUser(
  userId: string,
  status: "active" | "returned" | "all",
  skip: number,
  limit: number
): Promise<{ items: BorrowDoc[]; total: number }> {
  const query: Record<string, unknown> = { userId }
  if (status === "active") query.returnedAt = null
  if (status === "returned") query.status = "returned"

  const total = await borrows().countDocuments(query)
  const items = await borrows()
    .find(query)
    .sort(status === "active" ? { dueDate: 1 } : { borrowedAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray()

  return { items, total }
}
