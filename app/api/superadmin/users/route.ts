import { connectDB } from "@/lib/db";
import { hashPassword, requireSuperAdmin } from "@/lib/auth";
import { fail, internalError, ok } from "@/lib/api";
import { isValidObjectId } from "@/lib/security";
import Admin from "@/models/Admin";
import Book from "@/models/Book";
import Customer from "@/models/Customer";
import Salesman from "@/models/Salesman";
import Bill from "@/models/Bill";

export async function GET() {
  try {
    const superAdmin = await requireSuperAdmin();
    if (!superAdmin) return fail("Forbidden: Super Admin access required", 403);
    await connectDB();

    const users = await Admin.find({
      isDemo: { $ne: true },
      role: { $ne: "superadmin" },
      username: { $ne: "superadmin" },
    })
      .sort({ createdAt: -1 })
      .lean();

    const data = users.map((u) => ({
      _id: u._id.toString(),
      username: u.username,
      displayName: u.displayName || "",
      isActive: u.isActive !== false,
      createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : null,
      updatedAt: u.updatedAt ? new Date(u.updatedAt).toISOString() : null,
    }));

    return ok(data);
  } catch (error) {
    return internalError(error);
  }
}

export async function POST(request: Request) {
  try {
    const superAdmin = await requireSuperAdmin();
    if (!superAdmin) return fail("Forbidden: Super Admin access required", 403);
    await connectDB();

    const body = (await request.json()) as {
      username?: string;
      displayName?: string;
      password?: string;
      isActive?: boolean;
    };

    const username = String(body.username ?? "").trim().toLowerCase();
    const displayName = String(body.displayName ?? "").trim();
    const password = String(body.password ?? "");

    if (!username) return fail("Username is required");
    if (username.length > 80 || displayName.length > 80) return fail("Username or display name is too long");
    if (username === "superadmin") return fail("This username is reserved");
    if (password.length < 4 || password.length > 128) return fail("Password must be between 4 and 128 characters");

    const exists = await Admin.exists({ username });
    if (exists) return fail("A user with this username already exists");

    const created = await Admin.create({
      username,
      displayName: displayName || username,
      passwordHash: hashPassword(password),
      role: "user",
      isActive: body.isActive !== false,
      isDemo: false,
      expiresAt: null,
    });

    return ok({
      _id: created._id.toString(),
      username: created.username,
      displayName: created.displayName || "",
      isActive: created.isActive !== false,
      createdAt: created.createdAt ? new Date(created.createdAt).toISOString() : null,
    }, 201);
  } catch (error) {
    return internalError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const superAdmin = await requireSuperAdmin();
    if (!superAdmin) return fail("Forbidden: Super Admin access required", 403);
    await connectDB();

    const id = new URL(request.url).searchParams.get("id");
    if (!isValidObjectId(id)) return fail("Valid user ID is required");

    const target = await Admin.findById(id);
    if (!target) return fail("User not found", 404);
    if (target.role === "superadmin" || target.username === "superadmin") {
      return fail("Super Admin account cannot be modified here", 403);
    }
    if (target.isDemo) return fail("Use Demo Accounts section to edit demo users", 400);

    const body = (await request.json()) as {
      username?: string;
      displayName?: string;
      password?: string;
      isActive?: boolean;
    };

    const nextUsername = body.username !== undefined ? String(body.username).trim().toLowerCase() : target.username;
    if (!nextUsername) return fail("Username is required");
    if (nextUsername === "superadmin") return fail("This username is reserved");

    if (nextUsername !== target.username) {
      const duplicate = await Admin.exists({ _id: { $ne: id }, username: nextUsername });
      if (duplicate) return fail("Username already taken");
      target.username = nextUsername;
    }

    if (body.displayName !== undefined) {
      target.displayName = String(body.displayName).trim();
    }
    if (body.password && body.password.trim().length > 0) {
      if (body.password.length < 4) return fail("Password must be at least 4 characters");
      target.passwordHash = hashPassword(body.password);
    }
    if (body.isActive !== undefined) {
      target.isActive = Boolean(body.isActive);
    }

    await target.save();

    return ok({
      _id: target._id.toString(),
      username: target.username,
      displayName: target.displayName || "",
      isActive: target.isActive !== false,
      createdAt: target.createdAt ? new Date(target.createdAt).toISOString() : null,
    });
  } catch (error) {
    return internalError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const superAdmin = await requireSuperAdmin();
    if (!superAdmin) return fail("Forbidden: Super Admin access required", 403);
    await connectDB();

    const id = new URL(request.url).searchParams.get("id");
    if (!isValidObjectId(id)) return fail("Valid user ID is required");

    const target = await Admin.findById(id).lean();
    if (!target) return fail("User not found", 404);
    if (target.role === "superadmin" || target.username === "superadmin") {
      return fail("Super Admin account cannot be deleted", 403);
    }

    await Promise.all([
      Admin.deleteOne({ _id: target._id }),
      Book.deleteMany({ userId: target._id }),
      Customer.deleteMany({ userId: target._id }),
      Salesman.deleteMany({ userId: target._id }),
      Bill.deleteMany({ userId: target._id }),
    ]);

    return ok({ id });
  } catch (error) {
    return internalError(error);
  }
}
