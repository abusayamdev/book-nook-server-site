import { ObjectId } from "mongodb";

import { conflict, forbidden, notFound } from "../lib/errors.js";
import type {
  CreateBookInput,
  UpdateBookInput,
} from "../schemas/book.schema.js";
import {
  deleteBookIfIdle,
  findBookById,
  insertBook,
  listBooks as listBooksRepo,
  updateBook as updateBookRepo,
  type BookDoc,
} from "../repositories/book.repository.js";
import { countActiveBorrows } from "../repositories/borrow.repository.js";
import { getUserSnapshot } from "./user.service.js";

export interface BookDTO {
  id: string;
  title: string;
  author: string;
  category: string;
  image: string | null;
  description: string;
  publishedYear: number | null;
  totalCopies: number;
  availableCopies: number;
  isAvailable: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

export function toBookDTO(book: BookDoc): BookDTO {
  return {
    id: book._id.toHexString(),
    title: book.title,
    author: book.author,
    category: book.category,
    image: book.image,
    description: book.description,
    publishedYear: book.publishedYear,
    totalCopies: book.totalCopies,
    availableCopies: book.availableCopies,
    isAvailable: book.availableCopies > 0,
    createdBy: book.createdBy,
    createdByName: book.createdByName,
    createdAt: book.createdAt,
    updatedAt: book.updatedAt,
  };
}

export interface ListBooksInput {
  search?: string;
  category?: string;
  available?: boolean;
  createdBy?: string;
  sort: "newest" | "oldest" | "title_asc" | "title_desc";
  page: number;
  limit: number;
}

export async function listBooks(input: ListBooksInput) {
  const skip = (input.page - 1) * input.limit;
  const { items, total } = await listBooksRepo({ ...input, skip });
  return {
    items: items.map(toBookDTO),
    pagination: {
      page: input.page,
      limit: input.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / input.limit)),
    },
  };
}

export async function getBookOrThrow(id: string): Promise<BookDoc> {
  const book = await findBookById(new ObjectId(id));
  if (!book) throw notFound("Book not found");
  return book;
}

export async function createBook(
  userId: string,
  input: CreateBookInput,
): Promise<BookDTO> {
  const snapshot = await getUserSnapshot(userId);
  const now = new Date();
  const created = await insertBook({
    title: input.title,
    author: input.author,
    category: input.category,
    image: input.image ?? null,
    description: input.description ?? "",
    publishedYear: input.publishedYear ?? null,
    totalCopies: input.totalCopies,
    availableCopies: input.totalCopies,
    createdBy: userId,
    createdByName: snapshot.name,
    createdAt: now,
    updatedAt: now,
  });
  return toBookDTO(created);
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

export async function updateBook(
  userId: string,
  id: string,
  input: UpdateBookInput,
): Promise<BookDTO> {
  const book = await getBookOrThrow(id);
  if (book.createdBy !== userId) throw forbidden();

  const activeCount = await countActiveBorrows(book._id);
  if (input.totalCopies !== undefined && input.totalCopies < activeCount) {
    throw conflict(
      "TOTAL_COPIES_BELOW_ACTIVE_BORROWS",
      "Total copies cannot be lower than the number of copies currently borrowed",
    );
  }

  const setFields = stripUndefined(input) as Partial<BookDoc>;
  setFields.updatedAt = new Date();

  let filterExtra: Record<string, unknown> = { createdBy: userId };
  if (
    input.totalCopies !== undefined &&
    input.totalCopies !== book.totalCopies
  ) {
    setFields.availableCopies = input.totalCopies - activeCount;
    // Guard against a concurrent borrow changing availability mid-update.
    filterExtra = { createdBy: userId, availableCopies: book.availableCopies };
  }

  const updated = await updateBookRepo(book._id, filterExtra, setFields);
  if (!updated) {
    throw conflict(
      "BOOK_UPDATE_CONFLICT",
      "Book was modified concurrently, please retry",
    );
  }
  return toBookDTO(await getBookOrThrow(id));
}

export async function deleteBook(
  userId: string,
  id: string,
): Promise<{ id: string }> {
  const book = await getBookOrThrow(id);
  if (book.createdBy !== userId) throw forbidden();

  const activeCount = await countActiveBorrows(book._id);
  if (activeCount > 0) {
    throw conflict(
      "BOOK_HAS_ACTIVE_BORROWS",
      "Cannot delete a book while copies are borrowed",
    );
  }

  const deleted = await deleteBookIfIdle(book._id, userId, book.totalCopies);
  if (!deleted) {
    throw conflict(
      "BOOK_HAS_ACTIVE_BORROWS",
      "Cannot delete a book while copies are borrowed",
    );
  }
  return { id: book._id.toHexString() };
}
