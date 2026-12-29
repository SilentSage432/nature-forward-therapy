import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { auth } from "@/lib/auth";
import { isDeveloper } from "@/lib/rbac";
import { revalidateMaintenanceSurfaces } from "@/lib/public-cache";
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  setMaintenanceMode,
  getMaintenanceMode,
  bumpSessionEpoch,
  type OpsAuditActor,
} from "@/lib/system-settings";

function parseEnabled(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true";
  return false;
}

function developerActor(
  session: {
    user?: {
      id?: string | null;
      email?: string | null;
      role?: Role | null;
    } | null;
  } | null,
): OpsAuditActor | null {
  if (!isDeveloper(session?.user?.role)) return null;
  const id = session?.user?.id?.trim();
  const email = session?.user?.email?.trim();
  if (!id || !email) return null;
  return { id, email, role: "DEVELOPER" };
}

export async function GET(request: Request) {
  const session = await auth();
  if (!isDeveloper(session?.user?.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action");

  // Fail-safe: instantly force maintenance OFF and clear layout cache.
  if (action === "off") {
    const actor = developerActor(session);
    if (!actor) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const maintenance = await setMaintenanceMode(false, undefined, actor);
    revalidateMaintenanceSurfaces();
    return NextResponse.json({
      message: "Maintenance mode forced OFF. Layout cache cleared.",
      maintenance,
    });
  }

  const maintenance = await getMaintenanceMode();
  return NextResponse.json({
    maintenance,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(request: Request) {
  const session = await auth();
  const actor = developerActor(session);
  if (!actor) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (body.flushSessions === true) {
    const epoch = await bumpSessionEpoch(actor);
    return NextResponse.json({
      message: "Active JWT sessions invalidated. Users must sign in again.",
      sessionEpoch: epoch,
    });
  }

  if (!("enabled" in body)) {
    return NextResponse.json(
      { error: "Missing enabled flag." },
      { status: 400 },
    );
  }

  // Cleanly handle enabled === false (do not truthiness-coerce).
  const enabled =
    typeof body.enabled === "boolean"
      ? body.enabled
      : body.enabled === "true";

  const message =
    typeof body.message === "string" && body.message.trim()
      ? body.message.trim()
      : DEFAULT_MAINTENANCE_MESSAGE;

  const maintenance = await setMaintenanceMode(enabled, message, actor);

  // Bust maintenance tag + public surfaces immediately so toggle is visible.
  revalidateMaintenanceSurfaces();

  return NextResponse.json(
    {
      message: maintenance.enabled
        ? "Maintenance mode enabled. Public visitors will see the holding page."
        : "Maintenance mode disabled. Public site restored.",
      maintenance,
      enabledParsed: parseEnabled(body.enabled),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
