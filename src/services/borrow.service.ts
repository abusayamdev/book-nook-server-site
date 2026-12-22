import { ObjectId } from "mongodb"

import { getEnv } from "../config/env.js"
import { conflict, notFound } from "../lib/errors.js"
import {
  claimBookCopy,
  findBookById,
  releaseBookCopy,
} from "../repositories/book.repository.js"
import {
  closeBorrow,
  findActiveBorrow,
  findBorrowById,
  insertBorrow,
  listBorrowsByUser,
  type BorrowDoc,
} from "../repositories/borrow.repository.js"
import { getUserSnapshot } from "./user.service.js"

export interface BorrowDTO {
  id: string
  bookId: string
  bookTitle: string
  bookImage: string | null
  userId: string
  userEmail: string
  borrowedAt: Date
  dueDate: Date
  returnedAt: Date | null
  status: BorrowDoc["status"]
  isOverdue: boolean
  createdAt: Date
  updatedAt: Date
}

export function toBorrowDTO(borrow: BorrowDoc): BorrowDTO {
  return {
    id: borrow._id.toHexString(),
    bookId: borrow.bookId.toHexString(),
    bookTitle: borrow.bookTitle,
    bookImage: borrow.bookImage,
    userId: borrow.userId,
    userEmail: borrow.userEmail,
    borrowedAt: borrow.borrowedAt,
    dueDate: borrow.dueDate,
    returnedAt: borrow.returnedAt,
    status: borrow.status,
    isOverdue: borrow.status === "borrowed" && borrow.dueDate.getTime() < Date.now(),
    createdAt: borrow.createdAt,
    updatedAt: borrow.updatedAt,
  }
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  )
}

export async function borrowBook(userId: string, bookIdHex: string): Promise<BorrowDTO> {
  const bookId = new ObjectId(bookIdHex)
  const snapshot = await getUserSnapshot(userId)
  const book = await findBookById(bookId)
  if (!book) throw notFound("Book not found")

  if (book.createdBy === userId) {
    throw conflict("BOOK_OWNED_BY_USER", "You cannot borrow your own book")
  }

  const existing = await findActiveBorrow(userId, bookId)
  if (existing) {
    throw conflict("ALREADY_BORROWED", "You have already borrowed this book")
  }

  const claimed = await claimBookCopy(bookId)
  if (!claimed) {
    throw conflict("BOOK_NOT_AVAILABLE", "No copies available")
  }

  const now = new Date()
  const dueDate = new Date(now.getTime() + getEnv().BORROW_PERIOD_DAYS * 24 * 60 * 60 * 1000)

  try {
    const created = await insertBorrow({
      bookId,
      bookTitle: book.title,
      bookImage: book.image,
      userId,
      userEmail: snapshot.email,
      borrowedAt: now,
      dueDate,
      returnedAt: null,
      status: "borrowed",
      createdAt: now,
      updatedAt: now,
    })
    return toBorrowDTO(created)
  } catch (err) {
    // Compensation: give the claimed copy back before surfacing the failure.
    await releaseBookCopy(bookId)
    if (isDuplicateKeyError(err)) {
      throw conflict("ALREADY_BORROWED", "You have already borrowed this book")
    }
    throw err
  }
}

export async function listMyBorrows(
  userId: string,
  status: "active" | "returned" | "all",
  page: number,
  limit: number
) {
  const skip = (page - 1) * limit
  const { items, total } = await listBorrowsByUser(userId, status, skip, limit)
  return {
    items: items.map(toBorrowDTO),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  }
}

export async function returnBook(userId: string, borrowIdHex: string): Promise<BorrowDTO> {
  const borrowId = new ObjectId(borrowIdHex)
  const now = new Date()
  const closed = await closeBorrow(borrowId, userId, now)

  if (!closed) {
    const existing = await findBorrowById(borrowId)
    if (!existing || existing.userId !== userId) {
      throw notFound("Borrow record not found")
    }
    throw conflict("ALREADY_RETURNED", "This book has already been returned")
  }

  await releaseBookCopy(closed.bookId)
  return toBorrowDTO(closed)
}
