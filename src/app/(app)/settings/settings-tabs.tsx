import { PillTabs } from "@/components/motion/pill-tabs";

export function SettingsTabs({ tabs, active }: { tabs: readonly { id: string; label: string }[]; active: string }) {
  return (
    <PillTabs
      label="Settings sections"
      layoutId="settings-active-pill"
      className="mb-8"
      active={active}
      tabs={tabs.map((t) => ({ ...t, href: `/settings?tab=${t.id}` }))}
    />
  );
}
