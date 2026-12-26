import {
  CMS_EXPORT_EXCLUDED,
  CMS_EXPORT_INCLUDED,
  CMS_EXPORT_PRIVACY_NOTE,
  CMS_EXPORT_RESTORE_LIMIT,
  CMS_EXPORT_SUMMARY,
} from "@/lib/cms-export-disclosure";

export function CmsExportDisclosure({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <p className="mt-2 max-w-xl text-sm text-sage-light">{CMS_EXPORT_SUMMARY}</p>
    );
  }

  return (
    <div className="space-y-4 text-sm text-sage-light">
      <p>{CMS_EXPORT_SUMMARY}</p>
      <div>
        <p className="text-xs font-semibold tracking-wide text-gold uppercase">
          Included
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {CMS_EXPORT_INCLUDED.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <div>
        <p className="text-xs font-semibold tracking-wide text-gold uppercase">
          Not included
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {CMS_EXPORT_EXCLUDED.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <p>{CMS_EXPORT_RESTORE_LIMIT}</p>
      <p>{CMS_EXPORT_PRIVACY_NOTE}</p>
    </div>
  );
}
