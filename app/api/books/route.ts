import { connectDB } from "@/lib/db";
import { recordDeletion } from "@/lib/sync";
import { fail, internalError, ok, serialize } from "@/lib/api";
import { getCurrentUser, getUserScope } from "@/lib/auth";
import { isValidObjectId } from "@/lib/security";
import Book from "@/models/Book";

const clean = (input: Record<string, unknown>) => ({
  title: String(input.title ?? "").trim(),
  price: Number(input.price ?? 0),
  cost: Number(input.cost ?? 0),
  stock: Number(input.stock ?? 0),
});

export async function GET(request: Request) {
  try {
    await connectDB();
    const user = await getCurrentUser();
    if (!user) return fail("Unauthorized", 401);
    const available = new URL(request.url).searchParams.get("available") === "1";
    const filter = {
      ...getUserScope(user),
      ...(available ? { stock: { $gt: 0 } } : {}),
    };
    const rows = await Book.find(filter).sort({ title: 1 }).lean();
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

    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    const body = (await request.json()) as Record<string, unknown>;

    if (id && url.searchParams.get("action") === "add_stock") {
      if (!isValidObjectId(id)) return fail("Invalid book ID", 400);
      const addStock = Number(body.addStock);
      if (!Number.isInteger(addStock) || addStock <= 0) return fail("Invalid stock amount");
      const book = await Book.findOneAndUpdate(
        { _id: id, ...getUserScope(user) },
        { $inc: { stock: addStock } },
        { new: true }
      ).lean();
      return book ? ok(serialize(book)) : fail("Book not found", 404);
    }

    const values = clean(body);
    if (!values.title) return fail("Title is required");
    if (
      !Number.isFinite(values.price) ||
      !Number.isFinite(values.cost) ||
      !Number.isInteger(values.stock) ||
      values.price < 0 ||
      values.cost < 0 ||
      values.stock < 0
    ) {
      return fail("Invalid book values");
    }

    const existing = await Book.exists({
      ...getUserScope(user),
      title: { $regex: `^${values.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
    });
    if (existing) return fail("Book with this title already exists!");

    const book = await Book.create({
      ...values,
      userId: user._id,
      expiresAt: user.expiresAt ?? null,
    });
    return ok(serialize(book.toObject()), 201);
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
    if (!values.title) return fail("Title is required");

    const duplicate = await Book.exists({
      _id: { $ne: id },
      ...getUserScope(user),
      title: { $regex: `^${values.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
    });
    if (duplicate) return fail("Book with this title already exists!");

    const book = await Book.findOneAndUpdate(
      { _id: id, ...getUserScope(user) },
      values,
      { new: true, runValidators: true }
    ).lean();
    return book ? ok(serialize(book)) : fail("Book not found", 404);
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

    const book = await Book.findOneAndDelete({ _id: id, ...getUserScope(user) }).lean();
    if (!book) return fail("Book not found", 404);
    await recordDeletion("book", book._id, undefined, user.username === "admin" ? null : user._id);
    return ok({ id });
  } catch (error) {
    return internalError(error);
  }
}
