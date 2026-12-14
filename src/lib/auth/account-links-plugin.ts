// Better Auth plugin: Instagram-style linked logins.
//   POST /api/auth/account-links/switch  { userId, profileId? }  → session for a linked login (or same login)
//   POST /api/auth/account-links/link    { email, password }     → verify an existing login, link it, switch to it
//   POST /api/auth/account-links/create  { email, password, ... } → new login + business profile, linked, switched to
// Every endpoint requires the current session; a switch is only allowed to a login in the same group.

import { randomUUID } from "node:crypto";
import { APIError, createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { BetterAuthPlugin } from "better-auth";
import type { GenericEndpointContext } from "@better-auth/core";
import * as z from "zod";
import { getPool } from "@/lib/db/pool";
import { checkGstin, normalizeCode } from "@/lib/validation/india";
import { stateName } from "@/lib/india/states";
import { ACTIVE_PROFILE_COOKIE } from "@/lib/profile/mapping";
import { areLinked, linkUsers } from "@/lib/profile/linked-accounts";

const PROFILE_COOKIE_OPTS = {
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
  sameSite: "lax" as const,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
};

const password = z.string().min(8, "Password must be at least 8 characters.").max(128);
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address."));

const bad = (message: string) => new APIError("BAD_REQUEST", { message });

// The parts of a Better Auth endpoint context this file uses.
type Ctx = GenericEndpointContext & {
  context: GenericEndpointContext["context"] & { session?: { user: { id: string } } | null };
};

async function profileOf(userId: string, profileId: string | undefined): Promise<string | null> {
  const { rows } = await getPool().query<{ id: string }>(
    profileId
      ? "SELECT id FROM public.business_profiles WHERE user_id = $1 AND id = $2"
      : "SELECT id FROM public.business_profiles WHERE user_id = $1 ORDER BY is_default DESC NULLS LAST, created_at ASC LIMIT 1",
    profileId ? [userId, profileId] : [userId],
  );
  return rows[0]?.id ?? null;
}

/** Make `userId` the signed-in user on this device (a new Better Auth session), and pick its profile. */
async function activate(ctx: Ctx, userId: string, profileId?: string) {
  const user = await ctx.context.internalAdapter.findUserById(userId);
  if (!user) throw bad("That account no longer exists.");
  const pid = await profileOf(userId, profileId);
  if (profileId && !pid) throw bad("That profile isn't on this account.");
  const current = ctx.context.session;
  if (current?.user.id !== userId) {
    const session = await ctx.context.internalAdapter.createSession(userId);
    if (!session) throw bad("Couldn't switch account. Please try again.");
    await setSessionCookie(ctx, { session, user });
  }
  if (pid) ctx.setCookie(ACTIVE_PROFILE_COOKIE, pid, PROFILE_COOKIE_OPTS);
  return ctx.json({ ok: true, userId, profileId: pid });
}

export const accountLinks = () =>
  ({
    id: "account-links",
    endpoints: {
      switchLinkedAccount: createAuthEndpoint(
        "/account-links/switch",
        { method: "POST", use: [sessionMiddleware], body: z.object({ userId: z.string().min(1).max(100), profileId: z.uuid().optional() }) },
        async (ctx) => {
          const me = ctx.context.session.user.id;
          if (!(await areLinked(me, ctx.body.userId))) throw new APIError("FORBIDDEN", { message: "That account isn't linked to yours." });
          return activate(ctx as unknown as Ctx, ctx.body.userId, ctx.body.profileId);
        },
      ),

      linkExistingAccount: createAuthEndpoint(
        "/account-links/link",
        { method: "POST", use: [sessionMiddleware], body: z.object({ email: z.string().max(254), password: z.string().max(128) }) },
        async (ctx) => {
          const me = ctx.context.session.user.id;
          const parsed = email.safeParse(ctx.body.email);
          if (!parsed.success) throw bad("Enter a valid email address.");
          const target = await ctx.context.internalAdapter.findUserByEmail(parsed.data);
          const wrong = "That email and password don't match.";
          if (!target) {
            await ctx.context.password.hash(ctx.body.password); // same timing as a real check
            throw bad(wrong);
          }
          const cred = await ctx.context.internalAdapter.findCredentialAccount(target.user.id);
          if (!cred?.password || !(await ctx.context.password.verify({ hash: cred.password, password: ctx.body.password }))) throw bad(wrong);
          if (target.user.id === me) throw bad("You're already signed in to that account.");
          await linkUsers(me, target.user.id);
          return activate(ctx as unknown as Ctx, target.user.id);
        },
      ),

      createLinkedAccount: createAuthEndpoint(
        "/account-links/create",
        {
          method: "POST",
          use: [sessionMiddleware],
          body: z.object({
            email: z.string().max(254),
            password: z.string().max(128),
            name: z.string().trim().max(80).optional(),
            profileLabel: z.string().trim().min(1).max(60),
            businessName: z.string().trim().min(1).max(120),
            gstin: z.string().trim().max(15).optional(),
            stateCode: z.string().trim().regex(/^(\d{2})?$/).optional(),
            templateId: z.string().trim().regex(/^[a-z0-9_-]{1,40}$/).optional(),
          }),
        },
        async (ctx) => {
          const me = ctx.context.session.user.id;
          const b = ctx.body;
          const e = email.safeParse(b.email);
          if (!e.success) throw bad("Enter a valid email address.");
          const p = password.safeParse(b.password);
          if (!p.success) throw bad(p.error.issues[0].message);
          if (await ctx.context.internalAdapter.findUserByEmail(e.data))
            throw bad("An account with this email already exists. Use “Sign in to existing account” to link it.");

          let gstin: string | null = null;
          let pan: string | null = null;
          let stateCode = b.stateCode || null;
          if (b.gstin) {
            gstin = normalizeCode(b.gstin);
            const g = checkGstin(gstin);
            if (!g.ok) throw bad("That GSTIN doesn't look valid.");
            stateCode ??= g.stateCode;
            pan = g.pan;
          }

          const user = await ctx.context.internalAdapter.createUser({ email: e.data, name: b.name || b.businessName, emailVerified: false }, { method: "email-password" });
          await ctx.context.internalAdapter.createAccount({
            userId: user.id,
            providerId: "credential",
            accountId: user.id,
            password: await ctx.context.password.hash(p.data),
          });

          // Settings row (marks onboarding done) + the first business profile for the new login.
          const pool = getPool();
          const template = b.templateId || "default";
          await pool.query(
            `INSERT INTO public.profiles (user_id, business_name, legal_name, email, gst_status, gstin, pan, state_code, default_template_id, onboarding_completed)
             VALUES ($1::uuid, $2, $2, $3, $4, $5, $6, $7, $8, true)
             ON CONFLICT (user_id) DO NOTHING`,
            [user.id, b.businessName, e.data, gstin ? "regular" : "unregistered", gstin, pan, stateCode, template],
          );
          const profileId = randomUUID();
          await pool.query(
            `INSERT INTO public.business_profiles (id, user_id, profile_label, business_name, legal_name, gst_status, gstin, pan, state_code, state, email, default_template_id, is_default)
             VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $11, true)`,
            [profileId, user.id, b.profileLabel, b.businessName, gstin ? "regular" : "unregistered", gstin, pan, stateCode, stateCode ? stateName(stateCode) || null : null, e.data, template],
          );
          await linkUsers(me, user.id);
          return activate(ctx as unknown as Ctx, user.id, profileId);
        },
      ),
    },
  }) satisfies BetterAuthPlugin;
