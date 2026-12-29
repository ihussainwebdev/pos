import { connectDB } from "@/lib/db";
import { cleanExpiredDemoAccounts, createSession, hashPassword, SESSION_COOKIE, verifyPassword } from "@/lib/auth";
import { fail, internalError, ok } from "@/lib/api";
import { checkRateLimit, getClientIp } from "@/lib/security";
import Admin from "@/models/Admin";

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const limit = checkRateLimit(`login:${ip}`, 12, 15 * 60 * 1000);
    if (!limit.allowed) {
      return fail(`Too many login attempts. Please try again in ${Math.ceil(limit.retryAfterSec / 60)} minute(s).`, 429);
    }

    const { username, password } = await request.json() as { username?: string; password?: string };
    if (!username?.trim() || !password) return fail("Username and password are required");
    if (username.trim().length > 100 || password.length > 128) return fail("Invalid credentials format", 400);
    await connectDB();
    await cleanExpiredDemoAccounts();

    const normalized = username.trim().toLowerCase();
    let admin = await Admin.findOne({ username: normalized });
    if (!admin && normalized === "admin" && password === "adminbest") {
      admin = await Admin.create({
        username: "admin",
        displayName: "Admin",
        passwordHash: hashPassword("adminbest"),
        role: "user",
        isActive: true,
        isDemo: false,
      });
    }
    if (!admin && normalized === "superadmin" && password === "@HUSSAINtest") {
      admin = await Admin.create({
        username: "superadmin",
        displayName: "Super Admin",
        passwordHash: hashPassword("@HUSSAINtest"),
        role: "superadmin",
        isActive: true,
        isDemo: false,
      });
    }

    if (!admin) return fail("Invalid username or password", 401);

    if (admin.isActive === false) {
      return fail("This account has been disabled by Super Admin.", 403);
    }

    if (admin.isDemo && admin.expiresAt && new Date(admin.expiresAt) <= new Date()) {
      return fail("This demo account has expired and was automatically deleted after 24 hours. Please click 'Try Demo' to create a new one.", 401);
    }

    if (!verifyPassword(password, admin.passwordHash)) return fail("Invalid username or password", 401);

    const role = admin.role === "superadmin" || admin.username === "superadmin" ? "superadmin" : "user";
    if (role === "superadmin" && admin.role !== "superadmin") {
      admin.role = "superadmin";
      await admin.save();
    }

    const response = ok({
      username: admin.username,
      displayName: admin.displayName || "",
      role,
      isDemo: Boolean(admin.isDemo),
      demoPassword: admin.demoPassword,
      expiresAt: admin.expiresAt ? new Date(admin.expiresAt).toISOString() : null,
    });

    response.cookies.set(SESSION_COOKIE, createSession(admin._id.toString()), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: admin.isDemo ? 60 * 60 * 24 : 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error) {
    return internalError(error);
  }
}
