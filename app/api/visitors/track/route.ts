import { connectDB } from "@/lib/db";
import { fail, internalError, ok } from "@/lib/api";
import { checkRateLimit, getClientIp } from "@/lib/security";
import Visitor from "@/models/Visitor";

function isPrivateIp(ip: string): boolean {
  if (ip === "127.0.0.1" || ip === "::1" || ip === "localhost") return true;
  if (/^10\./.test(ip)) return true;
  if (/^192\.168\./.test(ip)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
  if (/^(fc|fd|fe80):/i.test(ip)) return true;
  return false;
}

function countryNameFromCode(code: string): string {
  if (!code || code.length !== 2) return "";
  try {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    return names.of(code.toUpperCase()) || code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

async function resolveGeo(request: Request, ip: string) {
  const headerCode = (
    request.headers.get("x-vercel-ip-country") ||
    request.headers.get("cf-ipcountry") ||
    ""
  ).trim().toUpperCase();
  const headerCity = decodeURIComponent((request.headers.get("x-vercel-ip-city") || "").trim());
  const headerRegion = decodeURIComponent((request.headers.get("x-vercel-ip-country-region") || "").trim());

  if (headerCode && headerCode !== "XX" && headerCode !== "T1") {
    return {
      country: countryNameFromCode(headerCode) || headerCode,
      countryCode: headerCode,
      city: headerCity,
      region: headerRegion,
    };
  }

  if (isPrivateIp(ip)) {
    return {
      country: "Local / Private",
      countryCode: "LOCAL",
      city: "Localhost",
      region: "",
    };
  }

  try {
    const res = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,regionName,city`,
      { signal: AbortSignal.timeout(2500), cache: "no-store" }
    );
    if (res.ok) {
      const data = (await res.json()) as {
        status?: string;
        country?: string;
        countryCode?: string;
        regionName?: string;
        city?: string;
      };
      if (data.status === "success" && data.country) {
        return {
          country: data.country,
          countryCode: data.countryCode || "",
          city: data.city || "",
          region: data.regionName || "",
        };
      }
    }
  } catch {
    // Fallback gracefully if geo service is unreachable
  }

  return {
    country: "Unknown",
    countryCode: "",
    city: "",
    region: "",
  };
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const limit = checkRateLimit(`visit:${ip}`, 30, 60 * 1000);
    if (!limit.allowed) return fail("Too many requests", 429);

    await connectDB();
    const userAgent = (request.headers.get("user-agent") || "").slice(0, 300);
    const now = new Date();

    const existing = await Visitor.findOne({ ip }).lean();
    if (existing) {
      const update: Record<string, unknown> = {
        lastVisitedAt: now,
        userAgent,
      };
      if (!existing.country || existing.country === "Unknown") {
        const geo = await resolveGeo(request, ip);
        if (geo.country && geo.country !== "Unknown") {
          update.country = geo.country;
          update.countryCode = geo.countryCode;
          update.city = geo.city;
          update.region = geo.region;
        }
      }
      await Visitor.updateOne({ ip }, { $set: update, $inc: { visits: 1 } });
      return ok({ tracked: true, unique: false });
    }

    const geo = await resolveGeo(request, ip);
    await Visitor.findOneAndUpdate(
      { ip },
      {
        $setOnInsert: {
          ip,
          country: geo.country,
          countryCode: geo.countryCode,
          city: geo.city,
          region: geo.region,
          userAgent,
          visits: 1,
          firstVisitedAt: now,
          lastVisitedAt: now,
        },
      },
      { upsert: true, new: true }
    );

    return ok({ tracked: true, unique: true });
  } catch (error) {
    return internalError(error);
  }
}
