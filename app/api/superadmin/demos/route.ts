import { connectDB } from "@/lib/db";
import { cleanExpiredDemoAccounts, hashPassword, requireSuperAdmin } from "@/lib/auth";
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
    await cleanExpiredDemoAccounts();

    const demos = await Admin.find({ isDemo: true }).sort({ createdAt: -1 }).lean();

    const data = demos.map((d) => ({
      _id: d._id.toString(),
      username: d.username,
      demoPassword: d.demoPassword || "",
      isActive: d.isActive !== false,
      expiresAt: d.expiresAt ? new Date(d.expiresAt).toISOString() : null,
      createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null,
    }));

    return ok(data);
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
    if (!isValidObjectId(id)) return fail("Valid demo account ID is required");

    const target = await Admin.findOne({ _id: id, isDemo: true });
    if (!target) return fail("Demo account not found", 404);

    const body = (await request.json()) as {
      username?: string;
      password?: string;
      extendHours?: number;
      isActive?: boolean;
    };

    if (body.username !== undefined) {
      const nextUsername = String(body.username).trim().toLowerCase();
      if (!nextUsername) return fail("Username is required");
      if (nextUsername === "superadmin") return fail("This username is reserved");
      if (nextUsername !== target.username) {
        const dup = await Admin.exists({ _id: { $ne: id }, username: nextUsername });
        if (dup) return fail("Username already exists");
        target.username = nextUsername;
      }
    }

    if (body.password && body.password.trim().length > 0) {
      if (body.password.length < 4) return fail("Password must be at least 4 characters");
      target.passwordHash = hashPassword(body.password);
      target.demoPassword = body.password;
    }

    if (body.isActive !== undefined) {
      target.isActive = Boolean(body.isActive);
    }

    let nextExpiresAt: Date | null = null;
    if (body.extendHours && Number(body.extendHours) > 0) {
      const base = target.expiresAt && new Date(target.expiresAt).getTime() > Date.now()
        ? new Date(target.expiresAt).getTime()
        : Date.now();
      nextExpiresAt = new Date(base + Number(body.extendHours) * 60 * 60 * 1000);
      target.expiresAt = nextExpiresAt;
    }

    await target.save();

    if (nextExpiresAt) {
      await Promise.all([
        Book.updateMany({ userId: target._id }, { $set: { expiresAt: nextExpiresAt } }),
        Customer.updateMany({ userId: target._id }, { $set: { expiresAt: nextExpiresAt } }),
        Salesman.updateMany({ userId: target._id }, { $set: { expiresAt: nextExpiresAt } }),
        Bill.updateMany({ userId: target._id }, { $set: { expiresAt: nextExpiresAt } }),
      ]);
    }

    return ok({
      _id: target._id.toString(),
      username: target.username,
      demoPassword: target.demoPassword || "",
      isActive: target.isActive !== false,
      expiresAt: target.expiresAt ? new Date(target.expiresAt).toISOString() : null,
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
    if (!isValidObjectId(id)) return fail("Valid demo account ID is required");

    const target = await Admin.findOne({ _id: id, isDemo: true }).lean();
    if (!target) return fail("Demo account not found", 404);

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
