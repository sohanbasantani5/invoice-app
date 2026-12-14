import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/server";
import { Sidebar } from "@/components/shell/sidebar";
import { BottomNav } from "@/components/shell/bottom-nav";
import { LazyCommandMenu } from "@/components/shell/command-menu-lazy";
import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { SetupNeeded } from "@/components/shell/setup-needed";
import { MobileProfileBar } from "@/components/shell/mobile-profile-bar";
import { profileSummaries } from "@/lib/profile/summaries";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, profile, profileError, allProfiles, activeProfile, supabase } = await getSession();
  if (!user) redirect("/login");
  if (profileError) return <SetupNeeded detail={profileError} />;
  if (!profile?.onboarding_completed) redirect("/onboarding");
  const profiles = await profileSummaries(supabase, allProfiles);

  return (
    <SmoothScroll>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[80] focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-on-accent"
      >
        Skip to content
      </a>
      <div className="flex min-h-dvh mb-0 pb-0">
        <Sidebar businessName={profile.business_name ?? ""} profiles={profiles} activeProfileId={activeProfile?.id ?? null} />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 mb-0 pb-0 outline-none">
          <MobileProfileBar profiles={profiles} activeProfileId={activeProfile?.id ?? null} />
          {children}
        </main>
      </div>
      <BottomNav />
      <LazyCommandMenu />
    </SmoothScroll>
  );
}
