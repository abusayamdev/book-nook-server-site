import { z } from "zod"

export const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid id format")

export const createBorrowSchema = z
  .object({
    bookId: objectIdSchema,
  })
  .strict()

export type CreateBorrowInput = z.infer<typeof createBorrowSchema>
