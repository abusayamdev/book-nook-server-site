import type { NextFunction, Request, Response } from "express"
import { createRemoteJWKSet, jwtVerify } from "jose"

import { jwtAudience, jwtIssuer, jwksUrl } from "../config/env.js"
import { unauthorized } from "../lib/errors.js"

declare global {
  namespace Express {
    interface Request {
      userId?: string
    }
  }
}

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null

function getJwks(): ReturnType<typeof createRemoteJWKSet> {
  if (!cachedJwks) {
    cachedJwks = createRemoteJWKSet(jwksUrl())
  }
  return cachedJwks
}

async function verifyBearer(req: Request): Promise<string> {
  const header = req.header("authorization") ?? ""
  const [scheme, token] = header.split(" ")
  if (scheme !== "Bearer" || !token) {
    throw unauthorized("Missing bearer token")
  }
  try {
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: jwtIssuer(),
      audience: jwtAudience(),
    })
    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      throw unauthorized("Invalid token subject")
    }
    return payload.sub
  } catch (err) {
    if (err instanceof Error && err.name === "AppError") throw err
    throw unauthorized("Invalid or expired token")
  }
}

/** Protects routes: identity comes only from the verified JWT `sub`. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    req.userId = await verifyBearer(req)
    next()
  } catch (err) {
    next(err)
  }
}

/** For public routes that optionally scope by the caller (e.g. ?createdBy=me). */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  if (!req.header("authorization")) {
    next()
    return
  }
  try {
    req.userId = await verifyBearer(req)
    next()
  } catch (err) {
    next(err)
  }
}
