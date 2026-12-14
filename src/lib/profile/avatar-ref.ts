/** A preset avatar is stored in the existing logo field as `avatar:<id>` (no DB change). */
export const AVATAR_PREFIX = "avatar:";

export function isAvatarRef(value: string | null | undefined): value is string {
  return typeof value === "string" && value.startsWith(AVATAR_PREFIX);
}

export function avatarRef(id: string): string {
  return `${AVATAR_PREFIX}${id}`;
}

export function avatarIdFromRef(value: string | null | undefined): string | null {
  return isAvatarRef(value) ? value.slice(AVATAR_PREFIX.length) : null;
}