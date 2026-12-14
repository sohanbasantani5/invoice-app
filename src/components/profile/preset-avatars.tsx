import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type Palette = { top: string; bottom: string; ink: string };
type Def = { id: string; label: string; palette: Palette; ears?: boolean; face: (ink: string) => ReactNode };

const stroke = (ink: string, w = 2.6) => ({ stroke: ink, strokeWidth: w, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" });

/** Round eye with a small shine, the base of most expressions. */
function Eye({ cx, cy, r = 3.6, ink }: { cx: number; cy: number; r?: number; ink: string }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={ink} />
      <circle cx={cx + r * 0.32} cy={cy - r * 0.34} r={r * 0.36} fill="#fff" />
    </g>
  );
}

const DEFS: Def[] = [
  {
    id: "sky-happy",
    label: "Sky",
    palette: { top: "#A6E1FF", bottom: "#379CF0", ink: "#0B2A4A" },
    face: (ink) => (
      <>
        <Eye cx={23} cy={30} r={4.6} ink={ink} />
        <Eye cx={41} cy={30} r={4.6} ink={ink} />
        <path d="M26 41 Q32 47 38 41" {...stroke(ink)} />
      </>
    ),
  },
  {
    id: "mint-wink",
    label: "Mint",
    palette: { top: "#C2F7DB", bottom: "#2FC488", ink: "#0B3B2A" },
    face: (ink) => (
      <>
        <Eye cx={23} cy={30} r={4} ink={ink} />
        <path d="M36.5 30.5 Q41 27 45.5 30.5" {...stroke(ink)} />
        <path d="M25 39.5 Q32 49 39 39.5Z" fill={ink} stroke={ink} strokeWidth={1.4} strokeLinejoin="round" />
        <ellipse cx={32} cy={44.6} rx={3.2} ry={2} fill="#FF8A8A" />
      </>
    ),
  },
  {
    id: "peach-blush",
    label: "Peach",
    palette: { top: "#FFDCC6", bottom: "#FF8872", ink: "#5A2418" },
    face: (ink) => (
      <>
        <Eye cx={23} cy={30} r={3.6} ink={ink} />
        <Eye cx={41} cy={30} r={3.6} ink={ink} />
        <ellipse cx={15.5} cy={38} rx={4.2} ry={2.8} fill="#FF4F6D" opacity={0.38} />
        <ellipse cx={48.5} cy={38} rx={4.2} ry={2.8} fill="#FF4F6D" opacity={0.38} />
        <path d="M28 40.5 Q32 44.5 36 40.5" {...stroke(ink, 2.4)} />
      </>
    ),
  },
  {
    id: "lavender-sleepy",
    label: "Lavender",
    palette: { top: "#E3D9FF", bottom: "#9F85EE", ink: "#2E2160" },
    face: (ink) => (
      <>
        <path d="M18.5 30 Q23 35 27.5 30" {...stroke(ink)} />
        <path d="M36.5 30 Q41 35 45.5 30" {...stroke(ink)} />
        <path d="M28.5 41.5 Q32 44 35.5 41.5" {...stroke(ink, 2.2)} />
        <path d="M49 17 h5 l-5 6 h5" {...stroke(ink, 1.6)} opacity={0.55} />
      </>
    ),
  },
  {
    id: "emerald-cool",
    label: "Emerald",
    palette: { top: "#3FD0AB", bottom: "#0A6A62", ink: "#04302D" },
    face: () => (
      <>
        <rect x={14.5} y={25.5} width={16} height={10.5} rx={5} fill="#06201F" />
        <rect x={33.5} y={25.5} width={16} height={10.5} rx={5} fill="#06201F" />
        <path d="M30.5 29.5 H33.5" stroke="#06201F" strokeWidth={2.4} />
        <path d="M18 28.5 L22 28.5" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" opacity={0.55} />
        <path d="M37 28.5 L41 28.5" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" opacity={0.55} />
        <path d="M26 42.5 Q32 47 38 42.5" stroke="#06201F" strokeWidth={2.6} strokeLinecap="round" fill="none" />
      </>
    ),
  },
  {
    id: "rose-starry",
    label: "Rose",
    palette: { top: "#FFD9E8", bottom: "#FF86B0", ink: "#5A1A38" },
    face: (ink) => (
      <>
        <path d="M23 23.5 L24.9 28.1 L29.5 30 L24.9 31.9 L23 36.5 L21.1 31.9 L16.5 30 L21.1 28.1Z" fill={ink} />
        <path d="M41 23.5 L42.9 28.1 L47.5 30 L42.9 31.9 L41 36.5 L39.1 31.9 L34.5 30 L39.1 28.1Z" fill={ink} />
        <path d="M27.5 41 Q32 47 36.5 41Z" fill={ink} stroke={ink} strokeWidth={1.4} strokeLinejoin="round" />
      </>
    ),
  },
  {
    id: "amber-grin",
    label: "Amber",
    palette: { top: "#FFE792", bottom: "#FFA21F", ink: "#5A3300" },
    face: (ink) => (
      <>
        <Eye cx={23} cy={29} r={3.4} ink={ink} />
        <Eye cx={41} cy={29} r={3.4} ink={ink} />
        <path d="M22.5 37.5 Q32 52 41.5 37.5Z" fill={ink} stroke={ink} strokeWidth={1.6} strokeLinejoin="round" />
        <ellipse cx={32} cy={45.8} rx={4} ry={2.2} fill="#FF7A7A" />
      </>
    ),
  },
  {
    id: "indigo-calm",
    label: "Indigo",
    palette: { top: "#8E9BFF", bottom: "#3640C0", ink: "#0C1048" },
    face: (ink) => (
      <>
        <path d="M18.5 30 H27.5 A4.5 4.5 0 0 1 18.5 30Z" fill={ink} />
        <path d="M36.5 30 H45.5 A4.5 4.5 0 0 1 36.5 30Z" fill={ink} />
        <path d="M17.5 30 H28.5 M35.5 30 H46.5" {...stroke(ink, 2)} />
        <path d="M28 42 Q32 44.5 36 42" {...stroke(ink, 2.3)} />
      </>
    ),
  },
  {
    id: "lilac-cat",
    label: "Lilac",
    ears: true,
    palette: { top: "#EBDAFF", bottom: "#B985EF", ink: "#3B1B66" },
    face: (ink) => (
      <>
        <Eye cx={22.5} cy={30} r={3.2} ink={ink} />
        <Eye cx={41.5} cy={30} r={3.2} ink={ink} />
        <path d="M25.5 39.5 Q28.75 44.5 32 39.5 Q35.25 44.5 38.5 39.5" {...stroke(ink, 2.3)} />
      </>
    ),
  },
  {
    id: "cyan-curious",
    label: "Cyan",
    palette: { top: "#B2F6FF", bottom: "#12BFDD", ink: "#07404D" },
    face: (ink) => (
      <>
        <circle cx={22.5} cy={29.5} r={6.2} fill="#fff" />
        <circle cx={41.5} cy={29.5} r={6.2} fill="#fff" />
        <circle cx={24.2} cy={27.8} r={3.2} fill={ink} />
        <circle cx={43.2} cy={27.8} r={3.2} fill={ink} />
        <circle cx={25.2} cy={26.7} r={1} fill="#fff" />
        <circle cx={44.2} cy={26.7} r={1} fill="#fff" />
        <ellipse cx={32} cy={43.5} rx={2.8} ry={3.4} fill={ink} />
      </>
    ),
  },
  {
    id: "slate-smirk",
    label: "Slate",
    palette: { top: "#DCE0E6", bottom: "#586170", ink: "#161A22" },
    face: (ink) => (
      <>
        <circle cx={23} cy={31} r={2.9} fill={ink} />
        <circle cx={41} cy={31} r={2.9} fill={ink} />
        <path d="M18.5 27.5 H27.5 M36.5 27.5 H45.5" {...stroke(ink, 2)} />
        <path d="M37 22.5 L46 20.5" {...stroke(ink, 2)} />
        <path d="M26.5 42.5 Q33.5 45 40 39.5" {...stroke(ink, 2.5)} />
      </>
    ),
  },
  {
    id: "lime-joy",
    label: "Lime",
    palette: { top: "#EEFF9E", bottom: "#93DB22", ink: "#2A4A05" },
    face: (ink) => (
      <>
        <path d="M18 31 Q23 24 28 31" {...stroke(ink, 2.8)} />
        <path d="M36 31 Q41 24 46 31" {...stroke(ink, 2.8)} />
        <path d="M24 38 Q32 51 40 38Z" fill={ink} stroke={ink} strokeWidth={1.6} strokeLinejoin="round" />
        <ellipse cx={32} cy={45.4} rx={3.6} ry={2} fill="#FF7A7A" />
      </>
    ),
  },
];

export const PRESET_AVATARS = DEFS.map(({ id, label }) => ({ id, label }));
export const PRESET_AVATAR_IDS = DEFS.map((d) => d.id);

export function isPresetAvatarId(id: string | null | undefined): id is string {
  return !!id && DEFS.some((d) => d.id === id);
}

/** A stable preset for a profile that hasn't picked one (same seed, same avatar, every time). */
export function defaultAvatarId(seed: string | null | undefined): string {
  let h = 2166136261;
  const s = seed || "profile";
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return DEFS[h % DEFS.length].id;
}

const BODY = "M32 3C48 3 61 14 61 32C61 48 49 61 32 61C15 61 3 48 3 32C3 14 16 3 32 3Z";

/** One cute blob mascot: a glowing rounded dome with an expressive face. */
export function PresetAvatar({ id, size = 40, className }: { id: string; size?: number; className?: string }) {
  const uid = useId().replace(/:/g, "");
  const def = DEFS.find((d) => d.id === id) ?? DEFS[0];
  const { top, bottom, ink } = def.palette;
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden
      focusable="false"
      className={cn("shrink-0 select-none", className)}
    >
      <defs>
        <linearGradient id={`g${uid}`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
        <radialGradient id={`s${uid}`} cx="0.3" cy="0.2" r="0.6">
          <stop offset="0" stopColor="#fff" stopOpacity="0.7" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      {def.ears && (
        <>
          <path d="M8 22 L11 3 L26 10Z" fill={bottom} stroke={bottom} strokeWidth={4} strokeLinejoin="round" />
          <path d="M56 22 L53 3 L38 10Z" fill={bottom} stroke={bottom} strokeWidth={4} strokeLinejoin="round" />
        </>
      )}
      <path d={BODY} fill={`url(#g${uid})`} />
      <path d={BODY} fill={`url(#s${uid})`} />
      <ellipse cx={20} cy={13.5} rx={9} ry={4.2} fill="#fff" opacity={0.38} transform="rotate(-24 20 13.5)" />
      {def.face(ink)}
    </svg>
  );
}