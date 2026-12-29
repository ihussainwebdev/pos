import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { connectDB } from "@/lib/db";
import Admin from "@/models/Admin";
import Book from "@/models/Book";
import Customer from "@/models/Customer";
import Salesman from "@/models/Salesman";
import Bill from "@/models/Bill";

export const SESSION_COOKIE = "pos_session";
const secret = process.env.AUTH_SECRET ?? "best-publishers-local-session-secret";

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

export function verifyPassword(password: string, stored: string) {
  const [salt, savedHash] = stored.split(":");
  if (!salt || !savedHash) return false;
  const attempt = scryptSync(password, salt, 64).toString("hex");
  return timingSafeEqual(Buffer.from(savedHash, "hex"), Buffer.from(attempt, "hex"));
}

export function createSession(userId: string) {
  const payload = `${userId}.${Date.now() + 1000 * 60 * 60 * 24 * 7}`;
  const signature = createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${signature}`;
}

export function isValidSession(value?: string) {
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = createHmac("sha256", secret).update(payload).digest("hex");
  if (parts[2].length !== expected.length || !timingSafeEqual(Buffer.from(parts[2]), Buffer.from(expected))) return false;
  return Number(parts[1]) > Date.now();
}

export async function authenticated() {
  return isValidSession((await cookies()).get(SESSION_COOKIE)?.value);
}

export type AuthUser = {
  _id: string;
  username: string;
  displayName?: string;
  role: "superadmin" | "user";
  isActive: boolean;
  isDemo: boolean;
  demoPassword?: string;
  expiresAt?: Date | null;
};

export async function cleanExpiredDemoAccounts() {
  try {
    const expired = await Admin.find({ isDemo: true, expiresAt: { $lte: new Date() } }).select("_id").lean();
    if (expired.length > 0) {
      const ids = expired.map((e) => e._id);
      await Promise.all([
        Admin.deleteMany({ _id: { $in: ids } }),
        Book.deleteMany({ userId: { $in: ids } }),
        Customer.deleteMany({ userId: { $in: ids } }),
        Salesman.deleteMany({ userId: { $in: ids } }),
        Bill.deleteMany({ userId: { $in: ids } }),
      ]);
    }
  } catch (err) {
    console.error("Failed to clean expired demo accounts", err);
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const sessionVal = cookieStore.get(SESSION_COOKIE)?.value;
  if (!sessionVal || !isValidSession(sessionVal)) return null;
  const userId = sessionVal.split(".")[0];
  if (!userId) return null;
  await connectDB();
  const user = await Admin.findById(userId).lean();
  if (!user) return null;
  if (user.isActive === false) return null;
  if (user.isDemo && user.expiresAt && new Date(user.expiresAt) <= new Date()) {
    await Promise.all([
      Admin.deleteOne({ _id: user._id }),
      Book.deleteMany({ userId: user._id }),
      Customer.deleteMany({ userId: user._id }),
      Salesman.deleteMany({ userId: user._id }),
      Bill.deleteMany({ userId: user._id }),
    ]);
    return null;
  }
  const role: "superadmin" | "user" =
    user.role === "superadmin" || user.username === "superadmin" ? "superadmin" : "user";
  return {
    _id: user._id.toString(),
    username: user.username,
    displayName: user.displayName || "",
    role,
    isActive: user.isActive !== false,
    isDemo: Boolean(user.isDemo),
    demoPassword: user.demoPassword,
    expiresAt: user.expiresAt,
  };
}

export async function requireSuperAdmin(): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  if (!user || user.role !== "superadmin") return null;
  return user;
}

export function getUserScope(user: AuthUser) {
  if (user.isDemo || user.username !== "admin") {
    return { userId: user._id };
  }
  return { $or: [{ userId: user._id }, { userId: { $exists: false } }, { userId: null }] };
}
