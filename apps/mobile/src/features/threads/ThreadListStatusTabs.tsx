import { THREAD_STATUS_TABS } from "@t3tools/client-runtime/state/thread-sort";
import type {
  ThreadStatusTab,
  ThreadStatusTabCounts,
} from "@t3tools/client-runtime/state/thread-sort";
import { msg, useGT, useMessages } from "gt-react-native";
import { ScrollView } from "react-native";

import { Chip } from "../../components/ui/Chip";

const LABELS: Record<ThreadStatusTab, string> = {
  all: msg("All", { $context: "thread status tab" }),
  open: msg("Open", { $context: "thread status tab" }),
  input: msg("Input", { $context: "thread status tab" }),
  failed: msg("Failed", { $context: "thread status tab" }),
  done: msg("Done", { $context: "thread status tab" }),
  read: msg("Read", { $context: "thread status tab" }),
  working: msg("Working", { $context: "thread status tab" }),
  waiting: msg("Waiting", { $context: "thread status tab" }),
  snoozed: msg("Snoozed", { $context: "thread status tab" }),
  settled: msg("Settled", { $context: "thread status tab" }),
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
      {tabs.map((tab) => (
        <Chip
          key={tab}
          size="small"
          label={tab === "all" ? resolve(LABELS[tab]) : `${resolve(LABELS[tab])} ${counts[tab]}`}
          accessibilityLabel={
            tab === "all"
              ? resolve(LABELS[tab])
              : gt("{label}, {count, plural, one {{count} thread} other {{count} threads}}", {
                  label: resolve(LABELS[tab]),
                  count: counts[tab],
                })
          }
          selected={tab === props.tab}
          onPress={() => props.onChange(tab)}
        />
      ))}
    </ScrollView>
  );
}
