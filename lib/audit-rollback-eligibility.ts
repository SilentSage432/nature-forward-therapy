/**
 * Pure Activity Log revert eligibility.
 *
 * Safe to import from client components. Contains no Prisma, auth, or secrets.
 * The server remains authoritative and must re-read the audit row before mutating.
 */

export const ROLLBACK_SUPPORTED_ENTITIES = [
  "BlogPost",
  "BookshelfItem",
  "PractitionerProfile",
  "AnnouncementBanner",
  "SiteConfig",
  "PracticeDetail",
] as const;

export type RollbackSupportedEntity = (typeof ROLLBACK_SUPPORTED_ENTITIES)[number];

export type AuditRollbackEligibilityInput = {
  action: string;
  entity: string;
  entityId: string | null;
  previousState: string | null;
  newState?: string | null;
};

export type StaticRollbackEligibility =
  | {
      eligible: true;
      entity: RollbackSupportedEntity;
      entityId: string;
      previous: Record<string, unknown>;
      snapshot: Record<string, unknown>;
    }
  | {
      eligible: false;
      reason:
        | "missing_previous_state"
        | "invalid_previous_state"
        | "unsupported_action"
        | "unsupported_entity"
        | "missing_entity_id"
        | "incompatible_snapshot";
      message: string;
    };

export type RuntimeRollbackEligibility =
  | { eligible: true }
  | {
      eligible: false;
      reason: "missing_target" | "already_reverted" | "stale" | "superseded";
      message: string;
    };

const SUPPORTED_ENTITY_SET = new Set<string>(ROLLBACK_SUPPORTED_ENTITIES);

const BLOG_FIELDS = [
  "title",
  "slug",
  "excerpt",
  "content",
  "category",
  "coverImage",
  "published",
  "publishedAt",
] as const;

const BOOKSHELF_FIELDS = [
  "title",
  "author",
  "type",
  "category",
  "coverImage",
  "personalNote",
  "externalUrl",
  "published",
] as const;

const PROFILE_FIELDS = [
  "name",
  "credentials",
  "location",
  "phone",
  "fax",
  "publicEmail",
  "tagline",
  "bio",
  "bioHighlight",
  "headshotPath",
  "headwayUrl",
  "psychologyTodayUrl",
  "heroBackgroundUrl",
  "aboutImageUrl",
  "specialtiesImageUrl",
  "contactImageUrl",
  "footerCredit",
] as const;

const ANNOUNCEMENT_FIELDS = [
  "text",
  "link",
  "linkText",
  "isActive",
  "isDismissible",
  "alignment",
  "theme",
  "fontStyle",
] as const;

const SITE_CONFIG_FIELDS = ["siteTitle", "siteDescription"] as const;

const PRACTICE_FIELDS = [
  "expertise",
  "paymentMethods",
  "therapyTypes",
  "processSteps",
] as const;

export function parseAuditSnapshot(
  raw: string | null | undefined,
): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function isRollbackSupportedEntity(
  entity: string,
): entity is RollbackSupportedEntity {
  return SUPPORTED_ENTITY_SET.has(entity);
}

export function isUnsupportedRollbackAction(action: string): boolean {
  const normalized = action.trim().toUpperCase();
  return (
    normalized === "ROLLBACK" ||
    normalized === "CREATE" ||
    normalized.startsWith("CREATE_") ||
    normalized === "DELETE" ||
    normalized.startsWith("DELETE_")
  );
}

function nestedPractice(
  previous: Record<string, unknown>,
): Record<string, unknown> | null {
  const practice = previous.practice;
  if (practice && typeof practice === "object" && !Array.isArray(practice)) {
    return practice as Record<string, unknown>;
  }
  return null;
}

function hasAnyKey(
  record: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  return keys.some((key) => Object.prototype.hasOwnProperty.call(record, key));
}

function snapshotCompatible(
  entity: RollbackSupportedEntity,
  previous: Record<string, unknown>,
): boolean {
  if (entity === "PracticeDetail") {
    const practice = nestedPractice(previous) ?? previous;
    if (!hasAnyKey(practice, PRACTICE_FIELDS)) return false;
    if (
      Object.prototype.hasOwnProperty.call(previous, "insurances") &&
      !Array.isArray(previous.insurances)
    ) {
      return false;
    }
    return true;
  }
  if (entity === "BlogPost") return hasAnyKey(previous, BLOG_FIELDS);
  if (entity === "BookshelfItem") return hasAnyKey(previous, BOOKSHELF_FIELDS);
  if (entity === "PractitionerProfile") return hasAnyKey(previous, PROFILE_FIELDS);
  if (entity === "AnnouncementBanner") {
    return hasAnyKey(previous, ANNOUNCEMENT_FIELDS);
  }
  return hasAnyKey(previous, SITE_CONFIG_FIELDS);
}

function resolveEntityId(
  log: AuditRollbackEligibilityInput,
  previous: Record<string, unknown>,
  snapshot: Record<string, unknown>,
): string | null {
  if (typeof log.entityId === "string" && log.entityId.trim()) {
    return log.entityId;
  }
  if (typeof snapshot.id === "string" && snapshot.id.trim()) return snapshot.id;
  if (typeof previous.id === "string" && previous.id.trim()) return previous.id;
  return null;
}

export function evaluateStaticRollbackEligibility(
  log: AuditRollbackEligibilityInput,
): StaticRollbackEligibility {
  if (!log.previousState) {
    return {
      eligible: false,
      reason: "missing_previous_state",
      message: "No previous snapshot available for this entry.",
    };
  }

  const previous = parseAuditSnapshot(log.previousState);
  if (!previous) {
    return {
      eligible: false,
      reason: "invalid_previous_state",
      message: "Previous snapshot is invalid JSON.",
    };
  }

  if (isUnsupportedRollbackAction(log.action)) {
    return {
      eligible: false,
      reason: "unsupported_action",
      message: "This action cannot be reverted.",
    };
  }

  if (!isRollbackSupportedEntity(log.entity)) {
    return {
      eligible: false,
      reason: "unsupported_entity",
      message: `Rollback is not supported for entity “${log.entity}”.`,
    };
  }

  const snapshot = nestedPractice(previous) ?? previous;
  const entityId = resolveEntityId(log, previous, snapshot);
  if (!entityId) {
    return {
      eligible: false,
      reason: "missing_entity_id",
      message: "Missing entity id for rollback.",
    };
  }

  if (!snapshotCompatible(log.entity, previous)) {
    return {
      eligible: false,
      reason: "incompatible_snapshot",
      message: "Previous snapshot is not compatible with this record type.",
    };
  }

  return {
    eligible: true,
    entity: log.entity,
    entityId,
    previous,
    snapshot,
  };
}

/** UI affordance only. Runtime safety is decided later on the server. */
export function canOfferAuditRollback(
  log: AuditRollbackEligibilityInput,
): boolean {
  return evaluateStaticRollbackEligibility(log).eligible;
}

function normalizeValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => normalizeValue(item));
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      next[key] = normalizeValue(record[key]);
    }
    return next;
  }
  return value;
}

function valuesEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(normalizeValue(left)) === JSON.stringify(normalizeValue(right));
}

function insuranceNames(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .map((row) => {
      if (typeof row === "string") return row;
      if (row && typeof row === "object" && "name" in row) {
        return String((row as { name: unknown }).name);
      }
      return null;
    })
    .filter((name): name is string => Boolean(name));
}

function pickComparableFields(
  entity: RollbackSupportedEntity,
  source: Record<string, unknown>,
): Record<string, unknown> {
  const comparable: Record<string, unknown> = {};
  const practiceSource =
    entity === "PracticeDetail" ? (nestedPractice(source) ?? source) : source;
  const fields =
    entity === "BlogPost"
      ? BLOG_FIELDS
      : entity === "BookshelfItem"
        ? BOOKSHELF_FIELDS
        : entity === "PractitionerProfile"
          ? PROFILE_FIELDS
          : entity === "AnnouncementBanner"
            ? ANNOUNCEMENT_FIELDS
            : entity === "SiteConfig"
              ? SITE_CONFIG_FIELDS
              : PRACTICE_FIELDS;

  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(practiceSource, field)) {
      comparable[field] = practiceSource[field];
    } else if (
      entity === "PracticeDetail" &&
      Object.prototype.hasOwnProperty.call(source, field)
    ) {
      comparable[field] = source[field];
    }
  }

  if (entity === "PracticeDetail") {
    const names = insuranceNames(source.insurances);
    if (names) comparable.insurances = names;
  }

  return comparable;
}

export function restorableStatesMatch(
  entity: RollbackSupportedEntity,
  current: Record<string, unknown>,
  expected: Record<string, unknown>,
): boolean {
  const expectedFields = pickComparableFields(entity, expected);
  const keys = Object.keys(expectedFields);
  if (keys.length === 0) return false;
  const currentFields = pickComparableFields(entity, current);
  return keys.every((key) => valuesEqual(currentFields[key], expectedFields[key]));
}

export function evaluateRuntimeRollbackEligibility(input: {
  entity: RollbackSupportedEntity;
  previous: Record<string, unknown>;
  newStateRaw?: string | null;
  current: Record<string, unknown> | null;
  laterAuditExists: boolean;
}): RuntimeRollbackEligibility {
  if (!input.current) {
    return {
      eligible: false,
      reason: "missing_target",
      message: "The target record is no longer available.",
    };
  }

  const alreadyReverted = restorableStatesMatch(
    input.entity,
    input.current,
    input.previous,
  );
  if (alreadyReverted) {
    return {
      eligible: false,
      reason: "already_reverted",
      message: "This entry has already been reverted.",
    };
  }

  if (input.laterAuditExists) {
    return {
      eligible: false,
      reason: "superseded",
      message: "A newer change has superseded this entry.",
    };
  }

  const newState = parseAuditSnapshot(input.newStateRaw ?? null);
  if (newState) {
    const comparableNew = pickComparableFields(input.entity, newState);
    if (Object.keys(comparableNew).length > 0) {
      const stillCurrent = restorableStatesMatch(
        input.entity,
        input.current,
        newState,
      );
      if (!stillCurrent) {
        return {
          eligible: false,
          reason: "stale",
          message: "This entry is no longer the current state of the record.",
        };
      }
    }
  }

  return { eligible: true };
}
