import { Router, type NextFunction, type Request, type Response } from "express"
import { z } from "zod"

import { invalidId, sendSuccess, unauthorized } from "../lib/errors.js"
import { parse } from "../lib/validate.js"
import { optionalAuth, requireAuth } from "../middleware/auth.js"
import { objectIdSchema } from "../schemas/borrow.schema.js"
import { createBookSchema, updateBookSchema } from "../schemas/book.schema.js"
import {
  createBook,
  deleteBook,
  getBookOrThrow,
  listBooks,
  toBookDTO,
  updateBook,
} from "../services/book.service.js"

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
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(80).optional(),
  available: z.enum(["true", "false"]).optional(),
  createdBy: z.string().trim().max(100).optional(),
  sort: z.enum(["newest", "oldest", "title_asc", "title_desc"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
})

// GET /books — public catalogue (supports ?createdBy=me with a JWT)
router.get(
  "/",
  wrap(optionalAuth),
  wrap(async (req: Request, res: Response) => {
    const query = parse(listQuerySchema, req.query)
    let createdBy: string | undefined
    if (query.createdBy === "me") {
      if (!req.userId) throw unauthorized()
      createdBy = req.userId
    } else if (query.createdBy) {
      createdBy = query.createdBy
    }

    const data = await listBooks({
      search: query.search,
      category: query.category,
      available: query.available === undefined ? undefined : query.available === "true",
      createdBy,
      sort: query.sort,
      page: query.page,
      limit: query.limit,
    })
    sendSuccess(res, 200, "Books retrieved", data)
  })
)

// GET /books/:id — public details
router.get(
  "/:id",
  wrap(async (req: Request, res: Response) => {
    const book = await getBookOrThrow(parseId(req.params.id as string))
    sendSuccess(res, 200, "Book retrieved", toBookDTO(book))
  })
)

// POST /books — authenticated owner creates a book
router.post(
  "/",
  wrap(requireAuth),
  wrap(async (req: Request, res: Response) => {
    const input = parse(createBookSchema, req.body)
    const book = await createBook(req.userId as string, input)
    sendSuccess(res, 201, "Book created", book)
  })
)

// PATCH /books/:id — owner only
router.patch(
  "/:id",
  wrap(requireAuth),
  wrap(async (req: Request, res: Response) => {
    const id = parseId(req.params.id as string)
    const input = parse(updateBookSchema, req.body)
    const book = await updateBook(req.userId as string, id, input)
    sendSuccess(res, 200, "Book updated", book)
  })
)

// DELETE /books/:id — owner only, no active borrows
router.delete(
  "/:id",
  wrap(requireAuth),
  wrap(async (req: Request, res: Response) => {
    const id = parseId(req.params.id as string)
    const data = await deleteBook(req.userId as string, id)
    sendSuccess(res, 200, "Book deleted", data)
  })
)

export default router
