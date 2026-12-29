import { connectDB } from "@/lib/db";
import { recordDeletion } from "@/lib/sync";
import { fail, internalError, ok, serialize } from "@/lib/api";
import { getCurrentUser, getUserScope } from "@/lib/auth";
import { isValidObjectId } from "@/lib/security";
import Salesman from "@/models/Salesman";

const clean = (value: Record<string, unknown>) => ({
  name: String(value.name ?? "").trim(),
  phone: String(value.phone ?? "").trim(),
});

export async function GET() {
  try {
    await connectDB();
    const user = await getCurrentUser();
    if (!user) return fail("Unauthorized", 401);
    const rows = await Salesman.find(getUserScope(user)).sort({ name: 1 }).lean();
    return ok(rows.map(serialize));
  } catch (error) {
    return internalError(error);
  }
}

export async function POST(request: Request) {
  try {
    await connectDB();
    const user = await getCurrentUser();
    if (!user) return fail("Unauthorized", 401);

    const values = clean((await request.json()) as Record<string, unknown>);
    if (!values.name) return fail("Name is required");

    const salesman = await Salesman.create({
      ...values,
      userId: user._id,
      expiresAt: user.expiresAt ?? null,
    });
    return ok(serialize(salesman.toObject()), 201);
  } catch (error) {
    return internalError(error);
  }
}

export async function PUT(request: Request) {
  try {
    await connectDB();
    const user = await getCurrentUser();
    if (!user) return fail("Unauthorized", 401);

    const id = new URL(request.url).searchParams.get("id");
    if (!isValidObjectId(id)) return fail("Valid ID required");

    const values = clean((await request.json()) as Record<string, unknown>);
    if (!values.name) return fail("Name is required");

    const salesman = await Salesman.findOneAndUpdate(
      { _id: id, ...getUserScope(user) },
      values,
      { new: true, runValidators: true }
    ).lean();
    return salesman ? ok(serialize(salesman)) : fail("Salesman not found", 404);
  } catch (error) {
    return internalError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await connectDB();
    const user = await getCurrentUser();
    if (!user) return fail("Unauthorized", 401);

    const id = new URL(request.url).searchParams.get("id");
    if (!isValidObjectId(id)) return fail("Valid ID required");

    const salesman = await Salesman.findOneAndDelete({ _id: id, ...getUserScope(user) }).lean();
    if (!salesman) return fail("Salesman not found", 404);
    await recordDeletion("salesman", salesman._id, undefined, user.username === "admin" ? null : user._id);
    return ok({ id });
  } catch (error) {
    return internalError(error);
  }
}
