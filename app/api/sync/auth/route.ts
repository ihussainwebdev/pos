import { connectDB } from "@/lib/db";
import { cleanExpiredDemoAccounts, hashPassword, verifyPassword } from "@/lib/auth";
import { fail, internalError, ok } from "@/lib/api";
import { rejectSyncRequest } from "@/lib/sync";
import { checkRateLimit, getClientIp } from "@/lib/security";
import Admin from "@/models/Admin";

export async function POST(request: Request) {
  const denied = rejectSyncRequest(request);
  if (denied) return denied;

  try {
    const ip = getClientIp(request);
    const limit = checkRateLimit(`sync-auth:${ip}`, 20, 15 * 60 * 1000);
    if (!limit.allowed) {
      return fail("Too many login attempts. Please try again later.", 429);
    }

    const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };
    const username = String(body.username ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");

    if (!username || !password) return fail("Username and password are required", 400);
    if (username.length > 100 || password.length > 128) return fail("Invalid credentials", 400);

    await connectDB();
    await cleanExpiredDemoAccounts();

    if (username === "superadmin") {
      return fail("Super Admin login is not allowed on Desktop. Please use the web panel.", 403);
    }

    let admin = await Admin.findOne({ username });
    if (!admin && username === "admin" && password === "adminbest") {
      admin = await Admin.create({
        username: "admin",
        displayName: "Admin",
        passwordHash: hashPassword("adminbest"),
        role: "user",
        isActive: true,
        isDemo: false,
      });
    }

    if (!admin) return fail("Invalid username or password", 401);

    if (admin.role === "superadmin" || admin.username === "superadmin") {
      return fail("Super Admin login is not allowed on Desktop. Please use the web panel.", 403);
    }

    if (admin.isActive === false) {
      return fail("This account has been disabled by Super Admin.", 403);
    }

    if (admin.isDemo && admin.expiresAt && new Date(admin.expiresAt) <= new Date()) {
      return fail("This demo account has expired (24h limit).", 401);
    }

    if (!verifyPassword(password, admin.passwordHash)) {
      return fail("Invalid username or password", 401);
    }

    return ok({
      userId: admin._id.toString(),
      username: admin.username,
      displayName: admin.displayName || "",
      isDemo: Boolean(admin.isDemo),
      expiresAt: admin.expiresAt ? new Date(admin.expiresAt).toISOString() : null,
    });
  } catch (error) {
    return internalError(error);
  }
}
