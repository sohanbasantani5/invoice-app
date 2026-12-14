import { avatarIdFromRef } from "@/lib/profile/avatar-ref";
import { PresetAvatar, defaultAvatarId, isPresetAvatarId } from "./preset-avatars";

type AvatarProfile = { id?: string | null; businessName?: string | null; label?: string | null; logoUrl?: string | null };

const REAL_IMAGE = /^(https:\/\/|\/|data:image\/)/;

/**
 * Profile picture used by the sidebar switcher, Settings → Profiles and the editor's From bar.
 * Uploaded image URL → that image; `avatar:<id>` → that preset; nothing → a stable preset for the profile.
 */
export function ProfileAvatar({ profile, size = 32 }: { profile: AvatarProfile; size?: number }) {
  const logo = profile.logoUrl ?? null;
  const ref = avatarIdFromRef(logo);
  if (logo && !ref && REAL_IMAGE.test(logo)) {
    return (
      <span aria-hidden style={{ width: size, height: size }} className="grid shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element -- signed URL from private branding storage */}
        <img src={logo} alt="" className="size-full object-contain p-0.5" />
      </span>
    );
  }
  const name = profile.businessName || profile.label || "";
  const id = isPresetAvatarId(ref) ? ref : defaultAvatarId(profile.id || name);
  return <PresetAvatar id={id} size={size} />;
}