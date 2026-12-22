import { z } from "zod"

export const BOOK_CATEGORIES = ["Fiction", "Science", "History", "Kids", "Others"] as const

const urlOrNull = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    try {
      new URL(value)
      return true
    } catch {
      return false
    }
  }, "image must be a valid URL")
  .nullable()
  .optional()

const currentYear = new Date().getFullYear()

export const createBookSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200),
    author: z.string().trim().min(1, "Author is required").max(120),
    category: z.enum(BOOK_CATEGORIES),
    image: urlOrNull,
    description: z.string().max(2000).optional().default(""),
    publishedYear: z.number().int().min(1450).max(currentYear).nullable().optional(),
    totalCopies: z.number().int().min(1, "Total copies must be at least 1").default(1),
  })
  .strict()

export const updateBookSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    author: z.string().trim().min(1).max(120).optional(),
    category: z.enum(BOOK_CATEGORIES).optional(),
    image: urlOrNull,
    description: z.string().max(2000).optional(),
    publishedYear: z.number().int().min(1450).max(currentYear).nullable().optional(),
    totalCopies: z.number().int().min(1).optional(),
  })
  .strict()

export type CreateBookInput = z.infer<typeof createBookSchema>
export type UpdateBookInput = z.infer<typeof updateBookSchema>
