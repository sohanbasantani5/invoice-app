"use client";

import { usePathname } from "next/navigation";
import type { ProfileSummary } from "@/lib/profile/mapping";
import { isEditorPath } from "./nav";
import { MobileProfileSwitcher } from "./profile-switcher";

/** Mobile/tablet header (below lg) holding the profile switcher. Hidden in the editor, like the bottom nav. */
export function MobileProfileBar({
  profiles,
  activeProfileId,
  currentUserId,
}: {
  profiles: ProfileSummary[];
  activeProfileId: string | null;
  currentUserId: string;
}) {
  const pathname = usePathname();
  if (profiles.length === 0 || isEditorPath(pathname)) return null;
  return (
    <div className="glass sticky top-0 z-30 flex items-center border-x-0 border-t-0 px-3 pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="min-w-0 py-1">
        <MobileProfileSwitcher profiles={profiles} activeId={activeProfileId} currentUserId={currentUserId} />
      </div>
    </div>
  );
}
