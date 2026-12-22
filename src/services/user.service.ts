import { ObjectId } from "mongodb"

import { getDb } from "../db/mongo.js"
import { unauthorized } from "../lib/errors.js"

export interface UserSnapshot {
  name: string
  email: string
}

/**
 * Resolve display snapshot from the Better Auth `user` collection (same DB).
 * Tries ObjectId _id, string _id, and the adapter-mapped `id` field.
 */
export async function getUserSnapshot(userId: string): Promise<UserSnapshot> {
  const or: Record<string, unknown>[] = [{ id: userId }, { _id: userId }]
  if (ObjectId.isValid(userId)) {
    or.push({ _id: new ObjectId(userId) })
  }

  const user = await getDb()
    .collection("user")
    .findOne({ $or: or }, { projection: { name: 1, email: 1 } })

  if (!user) {
    throw unauthorized("User record not found")
  }

  return {
    name: typeof user.name === "string" && user.name.trim() ? user.name : "Unknown user",
    email: typeof user.email === "string" ? user.email : "",
  }
}
