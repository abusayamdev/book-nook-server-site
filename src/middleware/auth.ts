import type { NextFunction, Request, Response } from "express"
import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from "jose"

import { jwtAudience, jwtIssuer, jwksUrl } from "../config/env.js"
import { AppError, unauthorized } from "../lib/errors.js"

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
    // Our own errors (missing token, missing subject) already carry a status.
    if (err instanceof Error && err.name === "AppError") throw err

    // A jose JOSE error means the token itself is bad: wrong signature,
    // expired, wrong issuer/audience, no matching key → 401.
    // JWKSTimeout is different: the JWKS endpoint did not answer in time.
    if (
      err instanceof joseErrors.JOSEError &&
      !(err instanceof joseErrors.JWKSTimeout)
    ) {
      throw unauthorized("Invalid or expired token")
    }

    // Anything else (e.g. fetch failed while downloading the JWKS from the
    // auth server) means we could not check the token at all → fail closed
    // with 503 instead of pretending the token was invalid.
    throw new AppError(
      503,
      "SERVICE_UNAVAILABLE",
      "Could not verify your session right now. Please try again."
    )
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
