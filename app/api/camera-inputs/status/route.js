import { getPool } from "@/lib/db";
import { CameraInputRepository } from "@/lib/camera-inputs/repository.mjs";
import { denyUnlessRoutePermission } from "@/lib/route-permission.mjs";

export async function GET() {
  const denied = await denyUnlessRoutePermission("system.manage_settings");
  if (denied) return denied;
  try {
    const inputs = await new CameraInputRepository(
      await getPool(),
    ).queueStatus();
    return Response.json(
      { inputs },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { error: "Unable to refresh Axis queue status" },
      { status: 503 },
    );
  }
}
