import { describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { cleanOrigin, resolveAuthBaseUrl, resolveTrustedOrigins } from "@/lib/auth/base-url";
import { hashPassword, isBcryptHash, verifyPassword } from "@/lib/auth/password";
import { normalizeCredentialAccount } from "@/lib/auth/credential";
import { RESET_LINK_EXPIRED, resetErrorMessage } from "@/lib/auth/reset-errors";

describe("Better Auth base URL", () => {
  it("uses BETTER_AUTH_URL, cleaning quotes and inline comments", () => {
    expect(resolveAuthBaseUrl({ BETTER_AUTH_URL: `http://localhost:3000" # Use your Vercel URL` })).toBe("http://localhost:3000");
    expect(resolveAuthBaseUrl({ BETTER_AUTH_URL: "https://invoice-app-sohan.vercel.app/" })).toBe("https://invoice-app-sohan.vercel.app");
  });

  it("falls back to the stable production domain, never the per-deployment VERCEL_URL", () => {
    expect(
      resolveAuthBaseUrl({ VERCEL_URL: "invoice-app-abc123-sohan.vercel.app", VERCEL_PROJECT_PRODUCTION_URL: "invoice-app-sohan.vercel.app" }),
    ).toBe("https://invoice-app-sohan.vercel.app");
    expect(resolveAuthBaseUrl({ VERCEL_URL: "invoice-app-abc123-sohan.vercel.app" })).toBe("http://localhost:3000");
    expect(resolveAuthBaseUrl({})).toBe("http://localhost:3000");
    expect(cleanOrigin("not a url")).toBeNull();
  });

  it("trusts the production domain and localhost", () => {
    const origins = resolveTrustedOrigins("http://localhost:3000", {});
    expect(origins).toContain("https://invoice-app-sohan.vercel.app");
    expect(origins).toContain("http://localhost:3000");
    expect(new Set(origins).size).toBe(origins.length);
  });
});

describe("password hashing", () => {
  it("hashes new passwords with Better Auth scrypt and verifies them", async () => {
    const h = await hashPassword("new-secret-123");
    expect(isBcryptHash(h)).toBe(false);
    expect(h).toContain(":");
    expect(await verifyPassword({ hash: h, password: "new-secret-123" })).toBe(true);
    expect(await verifyPassword({ hash: h, password: "wrong" })).toBe(false);
  });

  it("still verifies existing bcrypt hashes", async () => {
    const old = await bcrypt.hash("old-secret-123", 4);
    expect(await verifyPassword({ hash: old, password: "old-secret-123" })).toBe(true);
    expect(await verifyPassword({ hash: old, password: "nope" })).toBe(false);
  });

  it("treats missing or malformed hashes as a wrong password", async () => {
    expect(await verifyPassword({ hash: "", password: "x" })).toBe(false);
    expect(await verifyPassword({ hash: "garbage", password: "x" })).toBe(false);
  });
});

describe("credential account clean-up after reset", () => {
  type Row = { id: string; userId: string; providerId: string; accountId: string; password: string | null; updatedAt: number };
  function fakeDb(rows: Row[]) {
    return {
      rows,
      async query(sql: string, params: unknown[] = []) {
        if (sql.startsWith("SELECT")) {
          const r = rows
            .filter((x) => x.userId === params[0] && x.providerId === "credential" && (x.password ?? "") !== "")
            .sort((a, b) => b.updatedAt - a.updatedAt);
          return { rows: r.slice(0, 1).map((x) => ({ id: x.id })) };
        }
        if (sql.startsWith("DELETE")) {
          for (let i = rows.length - 1; i >= 0; i--)
            if (rows[i].userId === params[0] && rows[i].providerId === "credential" && rows[i].id !== params[1]) rows.splice(i, 1);
          return { rows: [] };
        }
        const r = rows.find((x) => x.id === params[1]);
        if (r) r.accountId = String(params[0]);
        return { rows: [] };
      },
    };
  }

  it("keeps one credential row with accountId = user id and leaves Google rows alone", async () => {
    const db = fakeDb([
      { id: "a", userId: "u1", providerId: "credential", accountId: "legacy-id", password: "$2a$old", updatedAt: 1 },
      { id: "b", userId: "u1", providerId: "credential", accountId: "u1", password: "new:hash", updatedAt: 5 },
      { id: "c", userId: "u1", providerId: "credential", accountId: "u1", password: null, updatedAt: 9 },
      { id: "g", userId: "u1", providerId: "google", accountId: "123", password: null, updatedAt: 3 },
      { id: "o", userId: "u2", providerId: "credential", accountId: "u2", password: "x:y", updatedAt: 1 },
    ]);
    expect(await normalizeCredentialAccount(db, "u1")).toBe(true);
    expect(db.rows.map((r) => r.id).sort()).toEqual(["b", "g", "o"]);
    expect(db.rows.find((r) => r.id === "b")?.password).toBe("new:hash");
  });

  it("fixes a credential row whose accountId isn't the user id", async () => {
    const db = fakeDb([{ id: "a", userId: "u1", providerId: "credential", accountId: "cuid123", password: "s:h", updatedAt: 1 }]);
    await normalizeCredentialAccount(db, "u1");
    expect(db.rows[0].accountId).toBe("u1");
  });

  it("reports failure when no usable password row exists", async () => {
    expect(await normalizeCredentialAccount(fakeDb([]), "u1")).toBe(false);
  });
});

describe("reset form errors", () => {
  it("explains expired links", () => {
    expect(resetErrorMessage("INVALID_TOKEN", "invalid token")).toBe(RESET_LINK_EXPIRED);
    expect(resetErrorMessage("PASSWORD_TOO_SHORT", "")).toBe("Use at least 8 characters.");
    expect(resetErrorMessage(null, "Server down")).toBe("Server down");
  });
});
