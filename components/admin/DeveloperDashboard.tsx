"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Database,
  Download,
  ExternalLink,
  RefreshCw,
  Server,
  Shield,
  Users,
} from "lucide-react";
import type {
  ActivityItem,
  ExternalLinkCheck,
} from "@/lib/admin-ops";
import type { SystemHealth } from "@/lib/system-health";
import {
  authSecretLabel,
  databaseCheckLabel,
  endpointCheckLabel,
} from "@/lib/admin-status-labels";
import { CMS_EXPORT_FEATURE_NAME } from "@/lib/cms-export-disclosure";
import { CmsExportDisclosure } from "@/components/admin/CmsExportDisclosure";

type DeveloperDashboardProps = {
  health: SystemHealth;
  activity: ActivityItem[];
  externalLinks: ExternalLinkCheck[];
};

function statusColor(status: string): string {
  if (
    status === "Operational" ||
    status === "Active" ||
    status === "Check succeeded" ||
    status === "Configured"
  ) {
    return "text-emerald-300";
  }
  if (status === "Degraded" || status === "Check slow") return "text-amber-300";
  return "text-red-300";
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-sage-dark/20 bg-forest/50 px-3 py-2">
      <p className="text-xs text-sage-dark">{label}</p>
      <p className="mt-1 font-heading text-sm font-semibold text-body-text">
        {value}
      </p>
    </div>
  );
}

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function DeveloperDashboard({
  health,
  activity,
  externalLinks,
}: DeveloperDashboardProps) {
  const [revalidateMessage, setRevalidateMessage] = useState<string | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const [exportPending, setExportPending] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  async function revalidateCache() {
    setPending(true);
    setRevalidateMessage(null);
    try {
      const res = await fetch("/api/admin/revalidate", { method: "POST" });
      const body = (await res.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;
      if (!res.ok) {
        setRevalidateMessage(body?.error ?? "Revalidation failed.");
      } else {
        setRevalidateMessage(
          body?.message ??
            "Cache refresh requested. Visitor pages were not independently checked.",
        );
      }
    } catch {
      setRevalidateMessage("Revalidation request failed.");
    } finally {
      setPending(false);
    }
  }

  async function exportBackup() {
    setExportPending(true);
    setExportMessage(null);
    try {
      const res = await fetch("/api/admin/backup");
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setExportMessage(body?.error ?? "Export failed.");
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? "nature-forward-backup.json";
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
      setExportMessage("Export downloaded.");
    } catch {
      setExportMessage("Network error while exporting.");
    } finally {
      setExportPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1 text-xs font-semibold text-gold">
          <Activity className="h-3.5 w-3.5" />
          Operations snapshot
        </p>
        <h1 className="font-heading text-3xl font-bold text-white">
          Developer Control Plane
        </h1>
        <p className="mt-2 text-sage-light">
          Request-time database check, record counts, and external endpoint
          responses collected when this page loaded.
        </p>
      </div>

      <article className="rounded-2xl border border-gold/35 bg-gradient-to-br from-forest-soft/90 to-forest/80 p-4 shadow-[0_0_28px_rgba(212,175,55,0.08)] sm:p-6">
        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-heading text-xl font-semibold text-gold">
              {CMS_EXPORT_FEATURE_NAME} (JSON)
            </h2>
            <CmsExportDisclosure compact />
          </div>
          <button
            type="button"
            onClick={() => void exportBackup()}
            disabled={exportPending}
            className="btn-gold inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-lg px-5 py-3 font-heading text-sm font-semibold text-forest disabled:opacity-60 sm:w-auto"
          >
            <Download
              className={`h-4 w-4 ${exportPending ? "animate-pulse" : ""}`}
            />
            {exportPending ? "Preparing…" : "Download export"}
          </button>
        </div>
        {exportMessage ? (
          <p className="mt-3 text-sm text-gold">{exportMessage}</p>
        ) : null}
      </article>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-sage-dark/30 bg-forest-soft/80 p-4 sm:p-6">
          <div className="mb-4 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sage-dark/40 text-gold">
                <Activity className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-heading text-lg font-semibold text-white">
                  Activity Feed / Recent Changes
                </h2>
                <p className="text-xs text-sage-light">
                  Latest record updates across the CMS
                </p>
              </div>
            </div>
            <Link
              href="/admin/activity"
              className="inline-flex min-h-[44px] items-center gap-1 text-xs text-gold hover:underline"
            >
              Open audit log
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
          {activity.length === 0 ? (
            <p className="text-sm text-sage-dark">No recent changes yet.</p>
          ) : (
            <ul className="space-y-3">
              {activity.slice(0, 6).map((item) => (
                <li
                  key={item.id}
                  className="rounded-lg border border-sage-dark/20 bg-forest/40 px-3 py-2"
                >
                  <p className="text-[10px] font-semibold tracking-wide text-gold uppercase">
                    {item.entity}
                  </p>
                  <p className="mt-0.5 text-sm text-sage-light">{item.summary}</p>
                  <p className="mt-1 text-[10px] text-sage-dark">
                    {formatWhen(item.at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="rounded-2xl border border-sage-dark/30 bg-forest-soft/80 p-4 sm:p-6">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sage-dark/40 text-gold">
              <ExternalLink className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-heading text-lg font-semibold text-white">
                External endpoint checks
              </h2>
              <p className="text-xs text-sage-light">
                On-demand HTTP checks from this server. A response does not
                prove booking, email delivery, or website availability.
              </p>
            </div>
          </div>
          <ul className="space-y-3">
            {externalLinks.map((link) => {
              const notConfigured = link.availability === "not-configured";
              return (
              <li
                key={link.id}
                className="rounded-lg border border-sage-dark/20 bg-forest/40 px-3 py-3"
              >
                <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
                  <div className="min-w-0">
                    <p className="font-heading text-sm font-semibold text-body-text">
                      {link.label}
                    </p>
                    {link.url ? (
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 block break-all text-xs text-sage-dark hover:text-gold"
                      >
                        {link.url}
                      </a>
                    ) : null}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase ${
                      notConfigured
                        ? "bg-sage-dark/40 text-sage-light"
                        : link.ok
                          ? "bg-emerald-400/15 text-emerald-300"
                          : "bg-red-400/15 text-red-300"
                    }`}
                  >
                    {endpointCheckLabel(link.availability, link.ok)}
                  </span>
                </div>
                <p className="mt-2 text-xs text-sage-dark">
                  {notConfigured
                    ? "Not configured"
                    : link.statusCode !== null
                      ? `HTTP ${link.statusCode}`
                      : link.error ?? "No response"}
                  {!notConfigured && link.latencyMs !== null
                    ? ` · ${link.latencyMs} ms`
                    : ""}
                </p>
              </li>
              );
            })}
          </ul>
        </article>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-2xl border border-sage-dark/30 bg-forest-soft/80 p-4 sm:p-6 md:col-span-1 lg:col-span-2">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sage-dark/40 text-gold">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-heading text-lg font-semibold text-white">
                Database check
              </h2>
              <p className="text-xs text-sage-light">
                Provider label: {health.database.provider}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <Metric
              label="Result"
              value={databaseCheckLabel(health.database.status)}
            />
            <Metric
              label="Response time"
              value={
                health.database.responseTimeMs === null
                  ? "—"
                  : `${health.database.responseTimeMs} ms`
              }
            />
            <Metric label="Prisma mode" value={health.database.connectionMode} />
            <p
              className={`text-sm font-semibold md:col-span-2 lg:col-span-1 ${statusColor(health.database.status)}`}
            >
              Database ping: {databaseCheckLabel(health.database.status)}
            </p>
          </div>
        </article>

        <article className="rounded-2xl border border-sage-dark/30 bg-forest-soft/80 p-4 sm:p-6 md:col-span-1 lg:col-span-2">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sage-dark/40 text-gold">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-heading text-lg font-semibold text-white">
                Hosting configuration
              </h2>
              <p className="text-xs text-sage-light">{health.server.runtime}</p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <Metric label="Environment" value={health.server.environment} />
            <Metric label="NODE_ENV" value={health.server.nodeEnv} />
            <Metric label="Listed routes" value={health.server.routeCount} />
            <Metric
              label="Public / Admin / API"
              value={`${health.server.publicRoutes} / ${health.server.adminRoutes} / ${health.server.apiRoutes}`}
            />
          </div>
        </article>

        <article className="rounded-2xl border border-sage-dark/30 bg-forest-soft/80 p-4 sm:p-6 md:col-span-1 lg:col-span-2">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sage-dark/40 text-gold">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-heading text-lg font-semibold text-white">
                Content counts
              </h2>
              <p className="text-xs text-sage-light">
                Record counts collected when this page loaded
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <Metric label="Specialties" value={health.content.specialties} />
            <Metric label="Focus tags" value={health.content.focusTags} />
            <Metric label="Insurances" value={health.content.insurances} />
            <Metric
              label="Practice details"
              value={health.content.practiceDetails}
            />
            <Metric label="Profiles" value={health.content.profiles} />
          </div>
        </article>

        <article className="rounded-2xl border border-sage-dark/30 bg-forest-soft/80 p-4 sm:p-6 md:col-span-1 lg:col-span-2">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sage-dark/40 text-gold">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-heading text-lg font-semibold text-white">
                Access configuration
              </h2>
              <p className="text-xs text-sage-light">
                Account counts and whether an auth secret is configured
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <Metric label="Total users" value={health.security.totalUsers} />
            <Metric label="Developers" value={health.security.developers} />
            <Metric label="Editors" value={health.security.editors} />
            <Metric
              label="Auth secret"
              value={authSecretLabel(health.security.authStatus)}
            />
            <p
              className={`text-sm font-semibold md:col-span-2 lg:col-span-4 ${statusColor(health.security.authStatus)}`}
            >
              Auth secret: {authSecretLabel(health.security.authStatus)}
            </p>
          </div>
        </article>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button
          type="button"
          onClick={() => void revalidateCache()}
          disabled={pending}
          className="btn-gold inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-5 py-3 font-heading text-sm font-semibold text-forest disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${pending ? "animate-spin" : ""}`} />
          {pending ? "Refreshing…" : "Refresh public cache"}
        </button>
        <Link
          href="/admin/users"
          className="btn-outline inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-5 py-3 font-heading text-sm font-semibold"
        >
          <Users className="h-4 w-4" />
          Manage System Users
        </Link>
        <Link
          href="/admin/backup"
          className="btn-outline inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-5 py-3 font-heading text-sm font-semibold"
        >
          <Download className="h-4 w-4" />
          CMS Content Export
        </Link>
      </div>
      {revalidateMessage ? (
        <p className="text-sm text-gold">{revalidateMessage}</p>
      ) : null}
    </div>
  );
}
