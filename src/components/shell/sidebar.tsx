"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import * as m from "motion/react-m";
import { LogOut, PanelLeftClose, PanelLeftOpen, Plus, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV, isActive } from "./nav";
import { ThemeToggle } from "./theme-toggle";
import { openCommandMenu } from "./command-menu-events";
import { signOut } from "@/app/(auth)/actions";
import type { ProfileSummary } from "@/lib/profile/mapping";
import { SidebarProfileSwitcher } from "./profile-switcher";
import { setSidebarCollapsed, useSidebarCollapsed } from "./sidebar-state";

const EASE = [0.22, 1, 0.36, 1] as const;

export function Sidebar({
  businessName,
  profiles = [],
  activeProfileId = null,
  currentUserId = null,
}: {
  businessName: string;
  profiles?: ProfileSummary[];
  activeProfileId?: string | null;
  currentUserId?: string | null;
}) {
  const pathname = usePathname();
  const collapsed = useSidebarCollapsed();

  const item = cn(
    "flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm",
    collapsed && "justify-center px-0",
  );
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-black/[0.06] bg-white/75 px-3 py-4 backdrop-blur-2xl transition-[width] duration-200 lg:flex dark:border-white/[0.06] dark:bg-surface/75",
        collapsed ? "w-16" : "w-60",
      )}
    >
      {profiles.length > 0 ? (
        <div className="mb-5">
          <SidebarProfileSwitcher profiles={profiles} activeId={activeProfileId} currentUserId={currentUserId} collapsed={collapsed} />
        </div>
      ) : (
        <div className={cn("mb-5 flex items-center gap-2 px-1", collapsed && "justify-center px-0")}>
          <Image aria-hidden src="/brand-icon.png" alt="" width={32} height={32} className="size-8 shrink-0 object-contain" />
          {!collapsed && (
            <span className="truncate font-heading text-[0.9375rem] font-semibold">
              {businessName || "Invoices"}
            </span>
          )}
        </div>
      )}

      <Link
        href="/invoices/new"
        prefetch
        aria-label={collapsed ? "New invoice" : undefined}
        className={cn(item, "mb-2 bg-accent font-medium text-on-accent hover:bg-accent-hover")}
      >
        <Plus className="size-[18px] stroke-[1.75]" aria-hidden />
        {!collapsed && "New invoice"}
      </Link>
      <button
        type="button"
        onClick={openCommandMenu}
        aria-label={collapsed ? "Search" : undefined}
        className={cn(item, "mb-4 text-ink-3 hover:bg-surface-2 hover:text-ink")}
      >
        <Search className="size-[18px] stroke-[1.5]" aria-hidden />
        {!collapsed && (
          <>
            <span>Search</span>
            <kbd className="ml-auto rounded border border-border px-1.5 font-sans text-[11px] text-ink-3">
              Ctrl K
            </kbd>
          </>
        )}
      </button>

      <nav aria-label="Main" className="flex flex-col gap-0.5">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              prefetch
              aria-current={active ? "page" : undefined}
              aria-label={collapsed ? label : undefined}
              className={cn(
                item,
                "relative",
                active ? "font-semibold text-accent" : "text-ink-2 transition-colors duration-200 hover:bg-black/[0.04] hover:text-ink dark:hover:bg-white/[0.05]",
              )}
            >
              {active && (
                <m.span
                  layoutId="sidebar-active-pill"
                  aria-hidden
                  className="absolute inset-0 rounded-lg bg-accent/[0.08] shadow-[inset_0_0_0_1px_rgba(20,83,60,0.10)]"
                  transition={{ duration: 0.4, ease: EASE }}
                />
              )}
              <Icon className={cn("relative size-[18px]", active ? "stroke-[2]" : "stroke-[1.5]")} aria-hidden />
              {!collapsed && <span className="relative">{label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-0.5">
        <ThemeToggle showLabel={!collapsed} className={cn(collapsed && "justify-center px-0")} />
        <form action={signOut}>
          <button
            type="submit"
            aria-label={collapsed ? "Sign out" : undefined}
            className={cn(item, "w-full text-ink-2 hover:bg-surface-2 hover:text-ink")}
          >
            <LogOut className="size-[18px] stroke-[1.5]" aria-hidden />
            {!collapsed && "Sign out"}
          </button>
        </form>
        <button
          type="button"
          onClick={() => setSidebarCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn(item, "text-ink-3 hover:bg-surface-2 hover:text-ink")}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-[18px] stroke-[1.5]" aria-hidden />
          ) : (
            <PanelLeftClose className="size-[18px] stroke-[1.5]" aria-hidden />
          )}
          {!collapsed && "Collapse"}
        </button>
      </div>
    </aside>
  );
}
