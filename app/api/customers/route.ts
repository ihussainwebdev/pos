import { connectDB } from "@/lib/db";
import { recordDeletion } from "@/lib/sync";
import { fail, internalError, ok, serialize } from "@/lib/api";
import { getCurrentUser, getUserScope } from "@/lib/auth";
import { isValidObjectId } from "@/lib/security";
import Customer from "@/models/Customer";

function clean(value: Record<string, unknown>) {
  return {
    name: String(value.name ?? "").trim(),
    phone: String(value.phone ?? "").trim(),
    address: String(value.address ?? "").trim(),
    percentage: Number(value.percentage ?? 0),
  };
}

export async function GET() {
  try {
    await connectDB();
    const user = await getCurrentUser();
    if (!user) return fail("Unauthorized", 401);
    const rows = await Customer.find(getUserScope(user)).sort({ name: 1 }).lean();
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
    if (!Number.isFinite(values.percentage) || values.percentage < 0 || values.percentage > 100) {
      return fail("Discount must be between 0 and 100");
    }

    const customer = await Customer.create({
      ...values,
      userId: user._id,
      expiresAt: user.expiresAt ?? null,
    });
    return ok(serialize(customer.toObject()), 201);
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
    if (!Number.isFinite(values.percentage) || values.percentage < 0 || values.percentage > 100) {
      return fail("Discount must be between 0 and 100");
    }

    const customer = await Customer.findOneAndUpdate(
      { _id: id, ...getUserScope(user) },
      values,
      { new: true, runValidators: true }
    ).lean();
    return customer ? ok(serialize(customer)) : fail("Customer not found", 404);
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

    const customer = await Customer.findOneAndDelete({ _id: id, ...getUserScope(user) }).lean();
    if (!customer) return fail("Customer not found", 404);
    await recordDeletion("customer", customer._id, undefined, user.username === "admin" ? null : user._id);
    return ok({ id });
  } catch (error) {
    return internalError(error);
  }
}
