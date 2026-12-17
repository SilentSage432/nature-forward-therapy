"use client";

import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useEditorPreview } from "@/components/admin/EditorPreviewContext";
import { SupportChatDrawer } from "@/components/admin/SupportChatDrawer";
import { supportDeskPlacementForPath } from "@/lib/homepage-studio/canvas-layout";

/**
 * Mounts the floating Tech Desk on all /admin/* pages for EDITORS,
 * or when a DEVELOPER enables Preview Editor View.
 */
export function AdminSupportChatHost() {
  const { data: session, status } = useSession();
  const { previewEditor } = useEditorPreview();
  const pathname = usePathname();

  const isEditor = session?.user?.role === "EDITOR";
  const forcePasswordBlocked =
    isEditor && session?.user?.mustChangePassword === true;

  const show =
    status === "authenticated" &&
    !forcePasswordBlocked &&
    (isEditor || previewEditor);

  if (!show) return null;

  // H5.2: placement only. Authorization above is unchanged.
  const placement = supportDeskPlacementForPath(pathname);
  if (placement === "hidden") return null;
  return <SupportChatDrawer placement={placement} />;
}
