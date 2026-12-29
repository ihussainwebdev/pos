import { getCurrentUser } from "@/lib/auth";
import { ok } from "@/lib/api";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return ok({ authenticated: false, user: null });
  return ok({
    authenticated: true,
    user: {
      username: user.username,
      displayName: user.displayName || "",
      role: user.role,
      isDemo: user.isDemo,
      demoPassword: user.demoPassword,
      expiresAt: user.expiresAt ? new Date(user.expiresAt).toISOString() : null,
    },
  });
}
