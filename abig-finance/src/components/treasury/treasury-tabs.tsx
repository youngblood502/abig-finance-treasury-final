import { TabLinks } from "@/components/layout/tab-links";

/** The two views of the weekly treasury. Both addresses are the ones the pages always had, and both open to the same people (the /treasury module). */
export function TreasuryTabs({ active }: { active: "accounts" | "overview" }) {
  return (
    <TabLinks label="Weekly treasury" active={active} tabs={[
      { key: "accounts", href: "/treasury", title: "Accounts this week" },
      { key: "overview", href: "/treasury/overview", title: "Week overview" },
    ]} />
  );
}
