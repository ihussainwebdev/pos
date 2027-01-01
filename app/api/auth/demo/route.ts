import { connectDB } from "@/lib/db";
import { cleanExpiredDemoAccounts, createSession, hashPassword, SESSION_COOKIE } from "@/lib/auth";
import { fail, internalError, ok } from "@/lib/api";
import { checkRateLimit, getClientIp } from "@/lib/security";
import Admin from "@/models/Admin";
import Book from "@/models/Book";
import Customer from "@/models/Customer";
import Salesman from "@/models/Salesman";
import Bill from "@/models/Bill";

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const limit = checkRateLimit(`demo:${ip}`, 6, 60 * 60 * 1000);
    if (!limit.allowed) {
      return fail("Demo account limit reached. Please try again later.", 429);
    }
    await connectDB();
    await cleanExpiredDemoAccounts();

    let username = "";
    let code = "";
    let exists = true;
    let attempts = 0;

    while (exists && attempts < 20) {
      attempts++;
      code = Math.floor(1000 + Math.random() * 9000).toString();
      username = `demo_${code}@pos.com`;
      exists = Boolean(await Admin.exists({ username }));
    }

    if (exists) {
      return fail("Could not generate a unique demo account. Please try again.");
    }

    const password = `demo${code}`;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours from now

    const demoAdmin = await Admin.create({
      username,
      passwordHash: hashPassword(password),
      isDemo: true,
      demoPassword: password,
      expiresAt,
    });

    // Seed realistic starter data for this demo user
    const sampleBooks = await Book.create([
      { userId: demoAdmin._id, title: "Oxford Progressive English Book 1", price: 450, cost: 300, stock: 45, expiresAt },
      { userId: demoAdmin._id, title: "General Science Class 8", price: 380, cost: 240, stock: 30, expiresAt },
      { userId: demoAdmin._id, title: "Modern Mathematics Class 10", price: 550, cost: 380, stock: 25, expiresAt },
      { userId: demoAdmin._id, title: "Urdu Qawaid-o-Insha", price: 320, cost: 200, stock: 50, expiresAt },
    ]);

    const sampleCustomer = await Customer.create({
      userId: demoAdmin._id,
      name: "Allied Grammar School",
      phone: "0300-1234567",
      address: "Main Boulevard, Lahore",
      percentage: 10,
      expiresAt,
    });

    await Customer.create({
      userId: demoAdmin._id,
      name: "City Book Store",
      phone: "0312-9876543",
      address: "Commercial Market, Rawalpindi",
      percentage: 15,
      expiresAt,
    });

    const sampleSalesman = await Salesman.create({
      userId: demoAdmin._id,
      name: "Muhammad Usman",
      phone: "0321-7654321",
      expiresAt,
    });

    // Create a starter bill so the dashboard graphs show live insights right away
    const book = sampleBooks[0];
    const qty = 3;
    const gross = book.price * qty;
    const discountAmount = (gross * sampleCustomer.percentage) / 100;
    const total = gross - discountAmount;
    const profit = total - (book.cost * qty);

    await Bill.create({
      userId: demoAdmin._id,
      billNo: `DEMO-${code}-1001`,
      customerId: sampleCustomer._id,
      customerName: sampleCustomer.name,
      customerPhone: sampleCustomer.phone,
      customerAddress: sampleCustomer.address,
      salesmanId: sampleSalesman._id,
      salesmanName: sampleSalesman.name,
      items: [{
        bookId: book._id,
        bookTitle: book.title,
        quantity: qty,
        price: book.price,
        cost: book.cost,
        discountPercent: sampleCustomer.percentage,
        gross,
        discountAmount,
        total,
      }],
      totalAmount: total,
      profit,
      isWalkIn: false,
      expiresAt,
    });

    const response = ok({
      username: demoAdmin.username,
      displayName: "Demo Account",
      role: "user",
      password,
      demoPassword: password,
      expiresAt: expiresAt.toISOString(),
      isDemo: true,
      message: "Demo account created successfully",
    }, 201);

    response.cookies.set(SESSION_COOKIE, createSession(demoAdmin._id.toString()), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24, // 24 hours
    });

    return response;
  } catch (error) {
    return internalError(error);
  }
}
