import { THREAD_STATUS_TABS } from "@t3tools/client-runtime/state/thread-sort";
import type {
  ThreadStatusTab,
  ThreadStatusTabCounts,
} from "@t3tools/client-runtime/state/thread-sort";
import { msg, part, plural, useGT, useMessages, type Msg } from "gt-react-native";
import { ScrollView } from "react-native";

import { Chip } from "../../components/ui/Chip";

const LABELS: Readonly<Record<ThreadStatusTab, string | Msg>> = {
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

/** One chip per status with threads, All first. Nothing while a search runs or the list is empty. */
export function ThreadListStatusTabs(props: {
  readonly tab: ThreadStatusTab;
  readonly counts: ThreadStatusTabCounts | null;
  readonly onChange: (tab: ThreadStatusTab) => void;
  /** List padding the scroller bleeds through so chips start where row content does. */
  readonly gutter: number;
  readonly inset: number;
}) {
  const { counts } = props;
  const gt = useGT();
  const resolve = useMessages();
  if (counts === null || counts.all === 0) return null;
  const tabs: ThreadStatusTab[] = [
    "all",
    ...(["open", ...THREAD_STATUS_TABS] as const).filter((tab) => counts[tab] > 0),
  ];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ marginHorizontal: -props.gutter }}
      contentContainerStyle={{ paddingHorizontal: props.inset, paddingBottom: 10, gap: 6 }}
    >
      {tabs.map((tab) => {
        const label = resolve(LABELS[tab]);
        const count = counts[tab];
        return (
          <Chip
            key={tab}
            size="small"
            label={tab === "all" ? label : `${label} ${count}`}
            accessibilityLabel={
              tab === "all"
                ? label
                : gt`${{ label }}, ${plural(
                    { count },
                    { one: part`${{ count }} thread`, other: part`${{ count }} threads` },
                  )}`
            }
            selected={tab === props.tab}
            onPress={() => props.onChange(tab)}
          />
        );
      })}
    </ScrollView>
  );
}
