import { timingSafeEqual } from "crypto";
import { Types, type ClientSession } from "mongoose";
import { fail } from "@/lib/api";
import Admin from "@/models/Admin";
import Bill from "@/models/Bill";
import Book from "@/models/Book";
import Customer from "@/models/Customer";
import Salesman from "@/models/Salesman";
import SyncState from "@/models/SyncState";
import Tombstone from "@/models/Tombstone";

export type SyncEntity = "book" | "customer" | "salesman" | "bill";

export type SyncUserScope = {
  userId: Types.ObjectId | null;
  username: string;
  isDemo: boolean;
  isLegacyAdmin: boolean;
  expiresAt: Date | null;
};

export function rejectSyncRequest(request: Request) {
  const configured = String(process.env.SYNC_API_KEY ?? "").trim();
  if (!configured) return fail("Sync is not configured on the server", 503);
  const provided = Buffer.from(String(request.headers.get("x-sync-key") ?? "").trim());
  const expected = Buffer.from(configured);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return fail("Unauthorized", 401);
  return null;
}

export async function resolveSyncUser(rawUserId?: string | null): Promise<{ scope: SyncUserScope | null; error: string | null }> {
  if (!rawUserId) {
    return {
      scope: { userId: null, username: "admin", isDemo: false, isLegacyAdmin: true, expiresAt: null },
      error: null,
    };
  }
  if (!Types.ObjectId.isValid(rawUserId)) {
    return { scope: null, error: "Invalid userId" };
  }
  const user = await Admin.findById(rawUserId).lean();
  if (!user) return { scope: null, error: "User not found" };
  if (user.role === "superadmin" || user.username === "superadmin") {
    return { scope: null, error: "Super Admin sync is not allowed" };
  }
  if (user.isActive === false) return { scope: null, error: "Account is disabled" };
  if (user.isDemo && user.expiresAt && new Date(user.expiresAt) <= new Date()) {
    return { scope: null, error: "Demo account has expired" };
  }
  return {
    scope: {
      userId: new Types.ObjectId(user._id.toString()),
      username: user.username,
      isDemo: Boolean(user.isDemo),
      isLegacyAdmin: user.username === "admin",
      expiresAt: user.expiresAt ? new Date(user.expiresAt) : null,
    },
    error: null,
  };
}

export function scopeMongoFilter(scope: SyncUserScope): Record<string, unknown> {
  if (scope.isLegacyAdmin) {
    return scope.userId
      ? { $or: [{ userId: scope.userId }, { userId: { $exists: false } }, { userId: null }] }
      : { $or: [{ userId: { $exists: false } }, { userId: null }] };
  }
  return { userId: scope.userId };
}

// Changes when Atlas is re-seeded, so desktops re-link their local rows instead of trusting stale ids.
export async function currentEpoch() {
  const state = await SyncState.collection.findOne({ key: "initialImport" });
  if (!state || state.status !== "completed") return null;
  const counts = await Promise.all([Book, Customer, Salesman, Bill].map((model) => model.collection.estimatedDocumentCount()));
  if (counts.every((count) => count === 0)) return null;
  const completedAt = state.completedAt ? new Date(state.completedAt).getTime() : 0;
  return `${state._id.toString()}:${completedAt}`;
}

export async function recordDeletion(
  entity: SyncEntity,
  remoteId: string | { toString(): string },
  session?: ClientSession,
  userId?: Types.ObjectId | string | null,
) {
  const now = new Date();
  const doc: Record<string, unknown> = { entity, remoteId: String(remoteId), deletedAt: now, createdAt: now, updatedAt: now };
  if (userId) doc.userId = typeof userId === "string" && Types.ObjectId.isValid(userId) ? new Types.ObjectId(userId) : userId;
  await Tombstone.collection.insertOne(doc, session ? { session } : {});
}
