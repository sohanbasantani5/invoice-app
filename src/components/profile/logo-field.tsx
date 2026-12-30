"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { saveProfileSection } from "@/lib/actions/profile";
import { avatarIdFromRef, avatarRef, isAvatarRef } from "@/lib/profile/avatar-ref";
import { avatarName } from "@/lib/profile/avatar-looks";
import { cn } from "@/lib/utils";
import { BrandingUpload } from "./branding-upload";
import { PRESET_AVATARS, PresetAvatar, defaultAvatarId, isPresetAvatarId } from "./preset-avatars";

/** Settings → Profile: pick one of the cute preset avatars, or upload your own logo. */
export function LogoField({ userId, path, seed }: { userId: string; path: string | null; seed: string }) {
  const router = useRouter();
  const [value, setValue] = useState<string | null>(path);
  const [resetKey, setResetKey] = useState(0);
  const [pending, start] = useTransition();
  const chosen = avatarIdFromRef(value);
  // With no choice made, the profile shows a stable default; highlight it so it's clear what is in use.
  const active = value ? (isPresetAvatarId(chosen) ? chosen : null) : defaultAvatarId(seed);

  function pick(id: string) {
    const prev = value;
    setValue(avatarRef(id));
    start(async () => {
      const res = await saveProfileSection("branding", { logo_path: avatarRef(id) });
      if (!res.ok) {
        setValue(prev);
        return void toast.error(res.error);
      }
      setResetKey((k) => k + 1); // clears the custom-logo preview below
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-label text-ink-2">Choose an avatar</p>
        <p className="text-caption">Shown in the sidebar, your profile list and the invoice editor. Invoice PDFs only print an uploaded logo.</p>
        <div role="radiogroup" aria-label="Choose an avatar" className="mt-3 grid grid-cols-6 gap-2 sm:max-w-md">
          {PRESET_AVATARS.map((a, i) => {
            const on = active === a.id;
            return (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={avatarName(i)}
                data-voice-label={avatarName(i)}
                data-voice-avatar={a.id}
                title={a.label}
                disabled={pending}
                onClick={() => pick(a.id)}
                className={cn(
                  "press relative grid aspect-square place-items-center rounded-2xl border p-1 transition-[background-color,border-color,box-shadow] duration-300",
                  on ? "border-accent bg-accent-soft shadow-[0_0_0_2px_var(--color-accent)]" : "border-border bg-surface hover:border-border-strong hover:bg-surface-2",
                )}
              >
                <PresetAvatar id={a.id} size={44} className="size-full max-h-11 max-w-11" />
                {on && (
                  <span aria-hidden className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-accent text-on-accent">
                    <Check className="size-2.5 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <BrandingUpload
        kind="logo"
        userId={userId}
        path={isAvatarRef(value) ? null : value}
        label="Upload custom logo"
        hint="PNG or JPEG, up to 1 MB. Printed on invoices."
        resetKey={resetKey}
        onChange={setValue}
      />
    </div>
  );
}