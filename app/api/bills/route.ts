import { connectDB } from "@/lib/db";
import { recordDeletion } from "@/lib/sync";
import { fail, internalError, ok, serialize } from "@/lib/api";
import { getCurrentUser, getUserScope, type AuthUser } from "@/lib/auth";
import { isValidObjectId } from "@/lib/security";
import Bill from "@/models/Bill";
import Book from "@/models/Book";
import Customer from "@/models/Customer";
import Salesman from "@/models/Salesman";

type IncomingItem = { bookId: string; quantity: number; discountPercent?: number };
type IncomingBill = { customerId?: string; salesmanId: string; walkIn?: { name?: string; phone?: string; address?: string } | null; items: IncomingItem[] };
const safeNumber = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

async function buildBill(input: IncomingBill, user: AuthUser, oldItems: Array<{ bookId: unknown; quantity: number }> = []) {
  if (!input.salesmanId) throw new Error("Salesman required");
  if (!Array.isArray(input.items) || input.items.length === 0) throw new Error("No items provided");

  const salesman = await Salesman.findOne({ _id: input.salesmanId, ...getUserScope(user) }).lean();
  if (!salesman) throw new Error("Salesman not found");

  const customer = input.walkIn ? null : await Customer.findOne({ _id: input.customerId, ...getUserScope(user) }).lean();
  if (!input.walkIn && !customer) throw new Error("Customer required");

  const requested = new Map<string, number>();
  for (const source of input.items) {
    const quantity = Math.floor(safeNumber(source.quantity));
    const discountPercent = safeNumber(source.discountPercent);
    if (!source.bookId || quantity < 1 || discountPercent < 0 || discountPercent > 100) throw new Error("Invalid bill item");
    requested.set(source.bookId, (requested.get(source.bookId) ?? 0) + quantity);
  }

  const oldQuantity = new Map<string, number>();
  for (const item of oldItems) {
    const key = String(item.bookId);
    oldQuantity.set(key, (oldQuantity.get(key) ?? 0) + item.quantity);
  }

  const sourceBooks = await Book.find({ _id: { $in: [...requested.keys()] }, ...getUserScope(user) }).lean();
  if (sourceBooks.length !== requested.size) throw new Error("Book not found");

  for (const book of sourceBooks) {
    if ((requested.get(String(book._id)) ?? 0) > book.stock + (oldQuantity.get(String(book._id)) ?? 0)) {
      throw new Error(`Insufficient stock for ${book.title}`);
    }
  }

  for (const item of oldItems) {
    await Book.findOneAndUpdate({ _id: String(item.bookId), ...getUserScope(user) }, { $inc: { stock: item.quantity } });
  }

  const items = [] as Array<Record<string, unknown>>;
  let totalAmount = 0;
  let profit = 0;

  for (const source of input.items) {
    const quantity = Math.floor(safeNumber(source.quantity));
    const discountPercent = safeNumber(source.discountPercent);
    if (!source.bookId || quantity < 1 || discountPercent < 0 || discountPercent > 100) throw new Error("Invalid bill item");

    const book = await Book.findOneAndUpdate(
      { _id: source.bookId, stock: { $gte: quantity }, ...getUserScope(user) },
      { $inc: { stock: -quantity } },
      { new: true }
    ).lean();
    if (!book) throw new Error("Insufficient stock or book not found");

    const gross = book.price * quantity;
    const discountAmount = (gross * discountPercent) / 100;
    const total = gross - discountAmount;
    totalAmount += total;
    profit += total - book.cost * quantity;
    items.push({
      bookId: book._id,
      bookTitle: book.title,
      quantity,
      price: book.price,
      cost: book.cost,
      discountPercent,
      gross,
      discountAmount,
      total,
    });
  }

  return { salesman, customer, items, totalAmount, profit };
}

async function nextBillNo(user: AuthUser) {
  if (user.isDemo) {
    const code = user.username.replace(/[^0-9]/g, "").slice(-4) || "0";
    let seq = 1001 + (await Bill.countDocuments({ userId: user._id }));
    let candidate = `DEMO-${code}-${seq}`;
    while (await Bill.exists({ billNo: candidate })) {
      seq += 1;
      candidate = `DEMO-${code}-${seq}`;
    }
    return candidate;
  }
  const [latest] = await Bill.aggregate<{ billNo: string }>([
    { $match: { billNo: /^\d+$/ } },
    { $addFields: { sequence: { $toInt: "$billNo" } } },
    { $sort: { sequence: -1 } },
    { $limit: 1 },
  ]);
  let nextNum = latest ? Number(latest.billNo) + 1 : 1001;
  while (await Bill.exists({ billNo: String(nextNum) })) {
    nextNum += 1;
  }
  return String(nextNum);
}

export async function GET(request: Request) {
  try {
    await connectDB();
    const user = await getCurrentUser();
    if (!user) return fail("Unauthorized", 401);

    const id = new URL(request.url).searchParams.get("id");
    if (id) {
      if (!isValidObjectId(id)) return fail("Invalid bill ID", 400);
      const bill = await Bill.findOne({ _id: id, ...getUserScope(user) }).lean();
      return bill ? ok(serialize(bill)) : fail("Bill not found", 404);
    }
    const rows = await Bill.find(getUserScope(user)).sort({ createdAt: -1 }).lean();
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

    if (id && url.searchParams.get("action") === "refund") {
      if (!isValidObjectId(id)) return fail("Invalid bill ID", 400);
      const bill = await Bill.findOne({ _id: id, ...getUserScope(user) }).lean();
      if (!bill) return fail("Bill not found", 404);
      for (const item of bill.items) {
        await Book.findOneAndUpdate({ _id: item.bookId, ...getUserScope(user) }, { $inc: { stock: item.quantity } });
      }
      await Bill.findOneAndDelete({ _id: id, ...getUserScope(user) });
      await recordDeletion("bill", bill._id, undefined, user.username === "admin" ? null : user._id);
      return ok({ message: "Bill refunded and stock restored" });
    }

    const input = (await request.json()) as IncomingBill;
    const built = await buildBill(input, user);
    const walk = input.walkIn;

    const bill = await Bill.create({
      billNo: await nextBillNo(user),
      userId: user._id,
      expiresAt: user.expiresAt ?? null,
      customerId: walk ? null : built.customer?._id,
      customerName: walk ? String(walk.name ?? "").trim() : built.customer?.name,
      customerPhone: walk ? String(walk.phone ?? "").trim() : built.customer?.phone,
      customerAddress: walk ? String(walk.address ?? "").trim() : built.customer?.address,
      salesmanId: built.salesman._id,
      salesmanName: built.salesman.name,
      items: built.items,
      totalAmount: built.totalAmount,
      profit: built.profit,
      isWalkIn: Boolean(walk),
    });

    return ok(serialize(bill.toObject()), 201);
  } catch (error) {
    return error instanceof Error && /^(Salesman|Customer|No items|Invalid bill item|Book not found|Insufficient stock)/.test(error.message)
      ? fail(error.message)
      : internalError(error);
  }
}

export async function PUT(request: Request) {
  try {
    await connectDB();
    const user = await getCurrentUser();
    if (!user) return fail("Unauthorized", 401);

    const id = new URL(request.url).searchParams.get("id");
    if (!isValidObjectId(id)) return fail("Valid ID required");

    const old = await Bill.findOne({ _id: id, ...getUserScope(user) }).lean();
    if (!old) return fail("Bill not found", 404);

    const input = (await request.json()) as IncomingBill;
    const built = await buildBill(input, user, old.items);
    const walk = input.walkIn;

    const bill = await Bill.findOneAndUpdate(
      { _id: id, ...getUserScope(user) },
      {
        customerId: walk ? null : built.customer?._id,
        customerName: walk ? String(walk.name ?? "").trim() : built.customer?.name,
        customerPhone: walk ? String(walk.phone ?? "").trim() : built.customer?.phone,
        customerAddress: walk ? String(walk.address ?? "").trim() : built.customer?.address,
        salesmanId: built.salesman._id,
        salesmanName: built.salesman.name,
        items: built.items,
        totalAmount: built.totalAmount,
        profit: built.profit,
        isWalkIn: Boolean(walk),
      },
      { new: true }
    ).lean();

    return ok(serialize(bill!));
  } catch (error) {
    return error instanceof Error && /^(Salesman|Customer|No items|Invalid bill item|Book not found|Insufficient stock)/.test(error.message)
      ? fail(error.message)
      : internalError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await connectDB();
    const user = await getCurrentUser();
    if (!user) return fail("Unauthorized", 401);

    const id = new URL(request.url).searchParams.get("id");
    if (!isValidObjectId(id)) return fail("Valid ID required");

    const bill = await Bill.findOneAndDelete({ _id: id, ...getUserScope(user) }).lean();
    if (!bill) return fail("Bill not found", 404);

    for (const item of bill.items) {
      await Book.findOneAndUpdate({ _id: item.bookId, ...getUserScope(user) }, { $inc: { stock: item.quantity } });
    }

    await recordDeletion("bill", bill._id, undefined, user.username === "admin" ? null : user._id);
    return ok({ id });
  } catch (error) {
    return internalError(error);
  }
}
