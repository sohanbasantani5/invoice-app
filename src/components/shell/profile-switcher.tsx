"use client";

// Instagram-style switcher for business profiles across every linked login.
// Desktop (sidebar): a matte popover. Mobile (top bar): tap or long-press (450 ms, with a small
// press-in and a haptic tick where supported) opens a bottom sheet.
// A profile on the signed-in login switches with a cookie; a profile on a linked login switches the
// signed-in account too (a fresh session for that login, checked on the server).

import { useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { toast } from "sonner";
import { Popover as P } from "@base-ui/react/popover";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { monogram, type ProfileSummary } from "@/lib/profile/mapping";
import { switchBusinessProfile } from "@/lib/actions/business-profiles";
import { AddAccountDialog } from "./add-account-dialog";

const EASE = "ease-[cubic-bezier(0.22,1,0.36,1)]";
const LONG_PRESS_MS = 450;

export function ProfileAvatar({ profile, size = 32 }: { profile: Pick<ProfileSummary, "businessName" | "label" | "logoUrl">; size?: number }) {
  const name = profile.businessName || profile.label;
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      className="grid shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-surface-2 font-semibold tracking-tight text-ink-2"
    >
      {profile.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed URL from private branding storage
        <img src={profile.logoUrl} alt="" className="size-full bg-white object-contain p-0.5" />
      ) : (
        monogram(name)
      )}
    </span>
  );
}

function subtitle(p: ProfileSummary) {
  return p.gstin ? `GSTIN ${p.gstin}` : p.isDefault ? "Personal" : p.label;
}

/** Detail pages belong to one profile: after a switch, go to that section's list instead. */
function landingAfterSwitch(pathname: string): string {
  const m = pathname.match(/^\/(invoices|clients)\/[^/]+/);
  return m ? `/${m[1]}` : pathname;
}

/** Switch to a profile on a linked login: the server checks the link and signs this device in to it. */
export async function switchToLinkedLogin(userId: string, profileId: string): Promise<string | null> {
  try {
    const res = await fetch("/api/auth/account-links/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ userId, profileId }),
    });
    if (res.ok) return null;
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    return body?.message || "Couldn't switch account.";
  } catch {
    return "Couldn't switch account. Check your connection.";
  }
}

function useSwitch(currentUserId: string | null) {
  const router = useRouter();
  const pathname = usePathname();
  const [, start] = useTransition();
  const [target, setTarget] = useState<string | null>(null);
  function go(p: ProfileSummary, activeId: string | null, done: () => void) {
    if (p.id === activeId) return done();
    setTarget(p.id);
    start(async () => {
      const crossLogin = Boolean(currentUserId && p.ownerUserId && p.ownerUserId !== currentUserId);
      if (crossLogin) {
        const err = await switchToLinkedLogin(p.ownerUserId, p.id);
        setTarget(null);
        if (err) return void toast.error(err);
        done();
        // The signed-in account changed: load the page fresh so everything reads the new session.
        window.location.assign(landingAfterSwitch(pathname));
        return;
      }
      const res = await switchBusinessProfile(p.id);
      setTarget(null);
      if (!res.ok) return void toast.error(res.error);
      done();
      const next = landingAfterSwitch(pathname);
      if (next !== pathname) router.push(next);
      router.refresh();
      toast.success(`Switched to ${p.label}`);
    });
  }
  return { go, target };
}

function ProfileList({
  profiles,
  activeId,
  currentUserId,
  onPick,
  onAdd,
  target,
  large = false,
}: {
  profiles: ProfileSummary[];
  activeId: string | null;
  currentUserId: string | null;
  onPick: (p: ProfileSummary) => void;
  onAdd: () => void;
  target: string | null;
  large?: boolean;
}) {
  const multiLogin = new Set(profiles.map((p) => p.ownerUserId)).size > 1;
  return (
    <div role="listbox" aria-label="Accounts and profiles" className="flex flex-col">
      {profiles.map((p) => {
        const active = p.id === activeId;
        const other = currentUserId && p.ownerUserId !== currentUserId;
        return (
          <button
            key={p.id}
            type="button"
            role="option"
            aria-selected={active}
            onClick={() => onPick(p)}
            className={cn(
              "flex w-full items-center gap-3 rounded-lg px-2.5 text-left transition-colors duration-150 hover:bg-ink/[0.04] focus-visible:bg-ink/[0.04] focus-visible:outline-none",
              large ? "min-h-14 py-2" : "min-h-11 py-1.5",
              target === p.id && "opacity-60",
            )}
          >
            <ProfileAvatar profile={p} size={large ? 40 : 30} />
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate font-medium text-ink", large ? "text-[0.9375rem]" : "text-sm")}>{p.businessName || p.label}</span>
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-ink-3">
                <span className="truncate">{subtitle(p)}</span>
                {multiLogin && p.ownerEmail && (
                  <span
                    className={cn(
                      "max-w-[60%] shrink-0 truncate rounded-full border px-1.5 py-px text-[10.5px] leading-tight",
                      other ? "border-border text-ink-3" : "border-accent/30 text-accent",
                    )}
                    title={p.ownerEmail}
                  >
                    {p.ownerEmail}
                  </span>
                )}
              </span>
            </span>
            {active && <Check className="size-4 shrink-0 stroke-2 text-accent" aria-label="Active" />}
          </button>
        );
      })}
      <div className="my-1 h-px bg-border" />
      <button
        type="button"
        onClick={onAdd}
        className={cn(
          "flex w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm font-medium text-ink-2 transition-colors duration-150 hover:bg-ink/[0.04] hover:text-ink focus-visible:bg-ink/[0.04] focus-visible:outline-none",
          large ? "min-h-12" : "min-h-10",
        )}
      >
        <span
          aria-hidden
          style={{ width: large ? 40 : 30, height: large ? 40 : 30 }}
          className="grid shrink-0 place-items-center rounded-full border border-dashed border-border-strong text-ink-3"
        >
          <Plus className="size-4 stroke-[1.75]" />
        </span>
        Add account or profile
      </button>
    </div>
  );
}

/** Sidebar trigger + popover (desktop, lg and up). */
export function SidebarProfileSwitcher({
  profiles,
  activeId,
  currentUserId = null,
  collapsed,
}: {
  profiles: ProfileSummary[];
  activeId: string | null;
  currentUserId?: string | null;
  collapsed: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const { go, target } = useSwitch(currentUserId);
  const active = profiles.find((p) => p.id === activeId) ?? profiles[0];
  if (!active) return null;

  return (
    <>
      <P.Root open={open} onOpenChange={setOpen}>
        <P.Trigger
          aria-label={`Business profile: ${active.businessName || active.label}. Switch profile`}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent data-[popup-open]:bg-surface-2",
            collapsed && "justify-center p-1",
          )}
        >
          <ProfileAvatar profile={active} size={32} />
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-heading text-[0.9375rem] leading-tight font-semibold text-ink">{active.businessName || active.label}</span>
                <span className="block truncate text-xs text-ink-3">{subtitle(active)}</span>
              </span>
              <ChevronsUpDown className="size-4 shrink-0 stroke-[1.5] text-ink-3" aria-hidden />
            </>
          )}
        </P.Trigger>
        <P.Portal>
          <P.Positioner side={collapsed ? "right" : "bottom"} align="start" sideOffset={8} collisionPadding={16} className="z-[70]">
            <P.Popup
              aria-label="Switch account or profile"
              data-lenis-prevent
              className={cn(
                "max-h-[min(70vh,var(--available-height))] w-[320px] origin-[var(--transform-origin)] overflow-y-auto rounded-xl border border-black/[0.08] bg-[#FAF9F6] p-1.5 shadow-[0_8px_24px_rgba(23,24,27,0.08)] outline-none transition-[opacity,transform] duration-200 dark:border-border dark:bg-surface",
                EASE,
                "data-[ending-style]:scale-[0.97] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.97] data-[starting-style]:opacity-0",
              )}
            >
              <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium tracking-[0.12em] text-ink-3 uppercase">Accounts & profiles</p>
              <ProfileList
                profiles={profiles}
                activeId={active.id}
                currentUserId={currentUserId}
                target={target}
                onPick={(p) => go(p, active.id, () => setOpen(false))}
                onAdd={() => {
                  setOpen(false);
                  setAdding(true);
                }}
              />
            </P.Popup>
          </P.Positioner>
        </P.Portal>
      </P.Root>
      <AddAccountDialog open={adding} onOpenChange={setAdding} />
    </>
  );
}

/** Mobile top-bar trigger: tap or long-press opens the bottom sheet. */
export function MobileProfileSwitcher({
  profiles,
  activeId,
  currentUserId = null,
}: {
  profiles: ProfileSummary[];
  activeId: string | null;
  currentUserId?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pressing, setPressing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firedLongPress = useRef(false);
  const { go, target } = useSwitch(currentUserId);
  const active = profiles.find((p) => p.id === activeId) ?? profiles[0];
  if (!active) return null;

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPressing(false);
  };
  const begin = () => {
    firedLongPress.current = false;
    setPressing(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      firedLongPress.current = true;
      setPressing(false);
      try {
        navigator.vibrate?.(12);
      } catch {}
      setOpen(true);
    }, LONG_PRESS_MS);
  };

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Business profile: ${active.businessName || active.label}. Switch account or profile`}
        onPointerDown={begin}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          // A long-press already opened the sheet; the click that follows it shouldn't toggle anything.
          if (firedLongPress.current) {
            firedLongPress.current = false;
            return;
          }
          setOpen(true);
        }}
        className={cn(
          "flex min-h-11 max-w-full touch-manipulation items-center gap-2.5 rounded-full py-1 pr-3 pl-1 text-left transition-transform duration-200 select-none [-webkit-touch-callout:none]",
          EASE,
          pressing ? "scale-[0.96]" : "scale-100",
        )}
      >
        <ProfileAvatar profile={active} size={32} />
        <span className="min-w-0">
          <span className="block truncate text-sm leading-tight font-semibold text-ink">{active.businessName || active.label}</span>
          <span className="block truncate text-[11px] text-ink-3">{subtitle(active)}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 stroke-[1.5] text-ink-3" aria-hidden />
      </button>
      <Dialog open={open} onOpenChange={setOpen} title="Switch account or profile" description="Each profile keeps its own invoices, clients and settings.">
        <ProfileList
          large
          profiles={profiles}
          activeId={active.id}
          currentUserId={currentUserId}
          target={target}
          onPick={(p) => go(p, active.id, () => setOpen(false))}
          onAdd={() => {
            setOpen(false);
            setAdding(true);
          }}
        />
      </Dialog>
      <AddAccountDialog open={adding} onOpenChange={setAdding} />
    </>
  );
}
