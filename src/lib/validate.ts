import type { ZodType } from "zod"

import { badRequest } from "./errors.js"

/** Parse with a Zod schema, converting failures to the standard 400 envelope shape. */
export function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) {
    const details: Record<string, string> = {}
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "body"
      if (!(key in details)) details[key] = issue.message
    }
    throw badRequest("Validation failed", details)
  }
  return result.data
}
