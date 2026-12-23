import "dotenv/config"

import { z } from "zod"

/** Production Vercel client that talks to the deployed API. */
export const DEFAULT_PRODUCTION_CLIENT_ORIGIN =
  "https://book-nook-client-side-three.vercel.app"

/** Remove trailing slashes so "https://app.vercel.app/" matches browser Origin "https://app.vercel.app". */
export function normalizeOrigin(value: string): string {
  return value.trim().replace(/\/+$/, "")
}

// Local dev defaults to localhost; on Vercel, default to the deployed client
// so the API works even if FRONTEND_URL / BETTER_AUTH_URL are not set there.
const defaultClientOrigin = process.env.VERCEL
  ? DEFAULT_PRODUCTION_CLIENT_ORIGIN
  : "http://localhost:3000"

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  DB_NAME: z.string().min(1).default("booknook"),
  FRONTEND_URL: z.string().min(1).default(defaultClientOrigin),
  BETTER_AUTH_URL: z.string().min(1).default(defaultClientOrigin),
  JWT_ISSUER: z.string().min(1).optional(),
  JWT_AUDIENCE: z.string().min(1).optional(),
  BORROW_PERIOD_DAYS: z.coerce.number().int().positive().default(14),
})

export type Env = z.infer<typeof envSchema>

let cached: Env | null = null

export function getEnv(): Env {
  if (cached) return cached
  const parsed = envSchema.safeParse(process.env)
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join(".") || "(env)").join(", ")
    throw new Error(`Invalid environment configuration: ${missing}`)
  }
  cached = parsed.data
  return cached
}

export function jwtIssuer(): string {
  const env = getEnv()
  return normalizeOrigin(env.JWT_ISSUER ?? env.BETTER_AUTH_URL)
}

export function jwtAudience(): string {
  const env = getEnv()
  return normalizeOrigin(env.JWT_AUDIENCE ?? env.BETTER_AUTH_URL)
}

export function jwksUrl(): URL {
  const base = normalizeOrigin(getEnv().BETTER_AUTH_URL)
  return new URL("/api/auth/jwks", base)
}
