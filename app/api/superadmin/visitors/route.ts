import { connectDB } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { fail, internalError, ok } from "@/lib/api";
import { isValidObjectId } from "@/lib/security";
import Visitor from "@/models/Visitor";

export async function GET() {
  try {
    const superAdmin = await requireSuperAdmin();
    if (!superAdmin) return fail("Forbidden: Super Admin access required", 403);
    await connectDB();

    const rows = await Visitor.find().sort({ lastVisitedAt: -1 }).lean();

    const todayStr = new Date().toISOString().slice(0, 10);
    const countryMap = new Map<string, { country: string; countryCode: string; uniqueVisitors: number }>();

    let todayUniqueIps = 0;
    const visitors = rows.map((row) => {
      const firstIso = row.firstVisitedAt ? new Date(row.firstVisitedAt).toISOString() : null;
      const lastIso = row.lastVisitedAt ? new Date(row.lastVisitedAt).toISOString() : null;
      if (firstIso?.startsWith(todayStr) || lastIso?.startsWith(todayStr)) {
        todayUniqueIps += 1;
      }

      const country = row.country || "Unknown";
      const countryCode = row.countryCode || "";
      const prev = countryMap.get(country);
      if (prev) {
        prev.uniqueVisitors += 1;
      } else {
        countryMap.set(country, { country, countryCode, uniqueVisitors: 1 });
      }

      return {
        _id: row._id.toString(),
        ip: row.ip,
        country,
        countryCode,
        city: row.city || "",
        region: row.region || "",
        userAgent: row.userAgent || "",
        firstVisitedAt: firstIso,
        lastVisitedAt: lastIso,
      };
    });

    const totalUniqueIps = visitors.length;
    const byCountry = Array.from(countryMap.values())
      .sort((a, b) => b.uniqueVisitors - a.uniqueVisitors)
      .map((item) => ({
        ...item,
        percentage: totalUniqueIps > 0 ? Number(((item.uniqueVisitors / totalUniqueIps) * 100).toFixed(1)) : 0,
      }));

    return ok({
      summary: {
        totalUniqueIps,
        totalCountries: byCountry.length,
        todayUniqueIps,
        topCountry: byCountry[0]?.country || "N/A",
      },
      byCountry,
      visitors,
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
    if (!isValidObjectId(id)) return fail("Valid visitor ID is required");

    const deleted = await Visitor.findByIdAndDelete(id).lean();
    if (!deleted) return fail("Visitor record not found", 404);
    return ok({ id });
  } catch (error) {
    return internalError(error);
  }
}
