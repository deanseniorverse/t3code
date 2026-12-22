import { msg, useGT, useMessages, type Msg } from "gt-react";

import {
  SIDEBAR_STATUS_TABS,
  type SidebarStatusTab,
  type SidebarStatusTabCounts,
} from "../sidebarStatusSort";
import { Button } from "../ui/button";

export const STATUS_TAB_LABELS: Readonly<Record<SidebarStatusTab, string | Msg>> = {
  all: msg({ context: "thread status tab" })`All`,
  open: msg({ context: "thread status tab" })`Open`,
  input: msg({ context: "thread status tab" })`Input`,
  failed: msg({ context: "thread status tab" })`Failed`,
  done: msg({ context: "thread status tab" })`Done`,
  read: msg({ context: "thread status tab" })`Read`,
  working: msg({ context: "thread status tab" })`Working`,
  waiting: msg({ context: "thread status tab" })`Waiting`,
  snoozed: msg({ context: "thread status tab" })`Snoozed`,
  settled: msg({ context: "thread status tab" })`Settled`,
};

/** Fork-only: All, then one tab per status group that has threads, each but All with its count. */
export function SidebarStatusTabs(props: {
  readonly tab: SidebarStatusTab;
  readonly counts: SidebarStatusTabCounts;
  readonly onChange: (tab: SidebarStatusTab) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  if (props.counts.all === 0) return null;
  const tabs = (["all", "open", ...SIDEBAR_STATUS_TABS] as const).filter(
    (tab) => tab === "all" || props.counts[tab] > 0,
  );
  return (
    <div
      role="tablist"
      aria-label={gt`Filter threads by status`}
      className="flex min-w-0 flex-wrap items-center gap-0.5 px-2 pb-1"
    >
      {tabs.map((tab) => (
        <Button
          key={tab}
          role="tab"
          size="xs"
          variant={tab === props.tab ? "secondary" : "ghost-muted"}
          aria-selected={tab === props.tab}
          onClick={() => props.onChange(tab)}
        >
          {resolve(STATUS_TAB_LABELS[tab])}
          {tab === "all" ? null : (
            <span className="tabular-nums opacity-60">{props.counts[tab]}</span>
          )}
        </Button>
      ))}
    </div>
  );
}
