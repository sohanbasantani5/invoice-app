"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { saveProfileSection, uploadBrandingImage } from "@/lib/actions/profile";
import { Button } from "@/components/ui/button";
import { isAvatarRef } from "@/lib/profile/avatar-ref";

const MAX_BYTES = 1024 * 1024;
const TYPES = ["image/png", "image/jpeg"];

/** Upload a logo or signature to private branding storage. */
export function BrandingUpload({
  kind,
  userId: _userId,
  path,
  label,
  hint,
  resetKey,
  onChange,
}: {
  kind: "logo" | "signature";
  userId: string;
  path: string | null;
  label: string;
  hint: string;
  /** Bumped by a parent that has replaced the image (e.g. picked a preset avatar): clears the preview. */
  resetKey?: number;
  onChange?: (path: string | null) => void;
}) {
  void _userId;
  const buttonName = /^upload/i.test(label) ? label : `Upload ${label.toLowerCase()}`;
  const input = useRef<HTMLInputElement>(null);
  const initial = isAvatarRef(path) ? null : path;
  const [current, setCurrent] = useState<string | null>(initial);
  const [url, setUrl] = useState<string | null>(initial);
  const [pending, start] = useTransition();

  const firstReset = useRef(true);
  useEffect(() => {
    if (firstReset.current) {
      firstReset.current = false;
      return;
    }
    setCurrent(null);
    setUrl(null);
  }, [resetKey]);

  // `url` holds the signed URL returned by the upload. It is set in the event handlers below, not
  // derived in an effect, so the storage path never replaces it.
  function onFile(file: File | undefined) {
    if (!file) return;
    if (!TYPES.includes(file.type)) return toast.error("Use a PNG, JPG, or JPEG image.");
    if (file.size > MAX_BYTES) return toast.error("Image must be 1 MB or smaller.");
    start(async () => {
      const res = await uploadBrandingImage(kind, file, current);
      if (!res.ok) return void toast.error(res.error);
      setCurrent(res.path);
      setUrl(res.url);
      onChange?.(res.path);
      toast.success(`${label} uploaded`);
    });
  }

  function remove() {
    start(async () => {
      const res = await saveProfileSection("branding", { [`${kind}_path`]: null });
      if (!res.ok) return void toast.error(res.error);
      setCurrent(null);
      setUrl(null);
      onChange?.(null);
    });
  }

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={() => input.current?.click()}
        data-voice-upload={kind}
        data-voice-label={`${buttonName} (button that opens the file picker)`}
        className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-border-strong bg-surface-2 text-ink-3 hover:border-accent hover:text-accent"
        aria-label={buttonName}
      >
        {current && url ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed URL from private storage
          <img src={url} alt="" className="max-h-full max-w-full object-contain p-1" />
        ) : (
          <ImagePlus className="size-5 stroke-[1.5]" aria-hidden />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-label text-ink-2">
          {label} <span className="ml-1 text-[11px] font-normal text-ink-3">Optional</span>
        </p>
        <p className="text-caption">{hint}</p>
      </div>
      {current && (
        <Button variant="ghost" size="icon-sm" onClick={remove} disabled={pending} aria-label={`Remove ${label.toLowerCase()}`} data-voice-label={`Remove ${label.toLowerCase()}`}>
          <Trash2 aria-hidden />
        </Button>
      )}
      <input
        ref={input}
        type="file"
        accept={TYPES.join(",")}
        className="sr-only"
        aria-label={buttonName}
        data-voice-upload-input={kind}
        tabIndex={-1}
        onChange={(e) => onFile(e.target.files?.[0])}
      />
    </div>
  );
}
