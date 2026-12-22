import { ObjectId, type Collection, type UpdateFilter } from "mongodb"

import { getDb } from "../db/mongo.js"

export interface BookDoc {
  _id: ObjectId
  title: string
  author: string
  category: string
  image: string | null
  description: string
  publishedYear: number | null
  totalCopies: number
  availableCopies: number
  createdBy: string
  createdByName: string
  createdAt: Date
  updatedAt: Date
}

export interface BookListFilter {
  search?: string
  category?: string
  available?: boolean
  createdBy?: string
  skip: number
  limit: number
  sort: "newest" | "oldest" | "title_asc" | "title_desc"
}

function books(): Collection<BookDoc> {
  return getDb().collection<BookDoc>("books")
}

export async function findBookById(id: ObjectId): Promise<BookDoc | null> {
  return books().findOne({ _id: id })
}

export async function listBooks(filter: BookListFilter): Promise<{ items: BookDoc[]; total: number }> {
  const query: Record<string, unknown> = {}
  if (filter.createdBy) query.createdBy = filter.createdBy
  if (filter.category) query.category = filter.category
  if (filter.available === true) query.availableCopies = { $gt: 0 }
  if (filter.available === false) query.availableCopies = 0
  if (filter.search) {
    query.$text = { $search: filter.search }
  }

  const sort: Record<string, 1 | -1> =
    filter.sort === "oldest"
      ? { createdAt: 1 }
      : filter.sort === "title_asc"
        ? { title: 1 }
        : filter.sort === "title_desc"
          ? { title: -1 }
          : { createdAt: -1 }

  const total = await books().countDocuments(query)
  const items = await books()
    .find(query)
    .sort(sort)
    .skip(filter.skip)
    .limit(filter.limit)
    .toArray()

  return { items, total }
}

export async function insertBook(doc: Omit<BookDoc, "_id">): Promise<BookDoc> {
  const result = await books().insertOne(doc as BookDoc)
  return { ...doc, _id: result.insertedId }
}

export async function updateBook(
  id: ObjectId,
  filterExtra: Record<string, unknown>,
  set: Partial<BookDoc>
): Promise<boolean> {
  const result = await books().updateOne(
    { _id: id, ...filterExtra },
    { $set: set } as UpdateFilter<BookDoc>
  )
  return result.modifiedCount === 1
}

/** Atomically take one copy. Returns false when no copy is available. */
export async function claimBookCopy(id: ObjectId): Promise<boolean> {
  const now = new Date()
  const result = await books().findOneAndUpdate(
    { _id: id, availableCopies: { $gt: 0 } },
    { $inc: { availableCopies: -1 }, $set: { updatedAt: now } }
  )
  return result !== null
}

/** Atomically return one copy (never above totalCopies, via pipeline $min). */
export async function releaseBookCopy(id: ObjectId): Promise<void> {
  const now = new Date()
  await books().findOneAndUpdate({ _id: id }, [
    {
      $set: {
        availableCopies: {
          $min: [{ $add: ["$availableCopies", 1] }, "$totalCopies"],
        },
        updatedAt: now,
      },
    },
  ])
}

export async function deleteBookIfIdle(
  id: ObjectId,
  createdBy: string,
  totalCopies: number
): Promise<boolean> {
  // availableCopies === totalCopies ⟺ no copies are out on borrow.
  const result = await books().deleteOne({
    _id: id,
    createdBy,
    totalCopies,
    availableCopies: totalCopies,
  })
  return result.deletedCount === 1
}
