import "dotenv/config"

import { z } from "zod"

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  DB_NAME: z.string().min(1).default("booknook"),
  FRONTEND_URL: z.string().min(1).default("http://localhost:3000"),
  BETTER_AUTH_URL: z.string().min(1).default("http://localhost:3000"),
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
  return env.JWT_ISSUER ?? env.BETTER_AUTH_URL
}

export function jwtAudience(): string {
  const env = getEnv()
  return env.JWT_AUDIENCE ?? env.BETTER_AUTH_URL
}

export function jwksUrl(): URL {
  const base = getEnv().BETTER_AUTH_URL.replace(/\/+$/, "")
  return new URL("/api/auth/jwks", base)
}
