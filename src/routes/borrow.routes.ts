import { Router, type NextFunction, type Request, type Response } from "express"
import { z } from "zod"

import { invalidId, sendSuccess } from "../lib/errors.js"
import { parse } from "../lib/validate.js"
import { requireAuth } from "../middleware/auth.js"
import { createBorrowSchema, objectIdSchema } from "../schemas/borrow.schema.js"
import { borrowBook, listMyBorrows, returnBook } from "../services/borrow.service.js"

const router = Router()

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>
const wrap =
  (fn: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next)
  }

function parseId(value: string): string {
  const result = objectIdSchema.safeParse(value)
  if (!result.success) throw invalidId()
  return result.data
}

const listQuerySchema = z.object({
  status: z.enum(["active", "returned", "all"]).default("all"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
})

// POST /borrows — borrow one copy
router.post(
  "/",
  wrap(requireAuth),
  wrap(async (req: Request, res: Response) => {
    const input = parse(createBorrowSchema, req.body)
    const borrow = await borrowBook(req.userId as string, input.bookId)
    sendSuccess(res, 201, "Book borrowed", borrow)
  })
)

// GET /borrows — caller's borrows only
router.get(
  "/",
  wrap(requireAuth),
  wrap(async (req: Request, res: Response) => {
    const query = parse(listQuerySchema, req.query)
    const data = await listMyBorrows(req.userId as string, query.status, query.page, query.limit)
    sendSuccess(res, 200, "Borrows retrieved", data)
  })
)

// DELETE /borrows/:id — return a book (record retained as history)
router.delete(
  "/:id",
  wrap(requireAuth),
  wrap(async (req: Request, res: Response) => {
    const id = parseId(req.params.id as string)
    const borrow = await returnBook(req.userId as string, id)
    sendSuccess(res, 200, "Book returned", borrow)
  })
)

export default router
