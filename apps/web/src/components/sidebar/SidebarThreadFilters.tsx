import type { EnvironmentId } from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, XIcon } from "lucide-react";

import {
  SIDEBAR_STATUS_TABS,
  type SidebarStatusTab,
  type SidebarStatusTabCounts,
} from "../sidebarStatusSort";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";

const ALL = "all";

interface FilterOption {
  readonly value: string;
  readonly label: string;
}

function FilterMenu(props: {
  readonly allLabel: string;
  readonly ariaLabel: string;
  readonly options: ReadonlyArray<FilterOption>;
  readonly value: string | null;
  readonly selectedLabel: string | null;
  readonly onChange: (value: string | null) => void;
}) {
  return (
    <Menu>
      <MenuTrigger
        render={<Button size="xs" variant={props.value === null ? "glass" : "secondary"} />}
        aria-label={props.ariaLabel}
        className="min-w-0 max-w-full"
      >
        <span className="min-w-0 truncate">{props.selectedLabel ?? props.allLabel}</span>
        <ChevronDownIcon />
      </MenuTrigger>
      <MenuPopup align="start" className="max-h-80 max-w-[min(18rem,var(--available-width))]">
        <MenuRadioGroup
          value={props.value ?? ALL}
          onValueChange={(value) => props.onChange(value === ALL ? null : (value as string))}
        >
          <MenuRadioItem value={ALL} closeOnClick>
            {props.allLabel}
          </MenuRadioItem>
          {props.options.map((option) => (
            <MenuRadioItem key={option.value} value={option.value} closeOnClick>
              <span className="min-w-0 truncate">{option.label}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

/** The iPhone list's environment and project pills, for the desktop and web sidebar. */
export function SidebarThreadFilters(props: {
  readonly environments: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
  }>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
  readonly projects: ReadonlyArray<FilterOption>;
  /** Null for every project; a label such as "2 projects" when several are chosen elsewhere. */
  readonly selectedProjectKey: string | null;
  readonly selectedProjectLabel: string | null;
  readonly onProjectChange: (projectKey: string | null) => void;
}) {
  const selectedEnvironment = props.environments.find(
    (environment) => environment.environmentId === props.selectedEnvironmentId,
  );
  const filtered = props.selectedEnvironmentId !== null || props.selectedProjectLabel !== null;
  const gt = useGT();
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-2 pb-1">
      {props.environments.length > 1 ? (
        <FilterMenu
          allLabel={gt("All environments")}
          ariaLabel={gt("Filter threads by environment")}
          options={props.environments.map((environment) => ({
            value: environment.environmentId,
            label: environment.label,
          }))}
          value={props.selectedEnvironmentId}
          selectedLabel={selectedEnvironment?.label ?? null}
          onChange={(value) => props.onEnvironmentChange(value as EnvironmentId | null)}
        />
      ) : null}
      <FilterMenu
        allLabel={gt("All projects")}
        ariaLabel={gt("Filter threads by project")}
        options={props.projects}
        value={props.selectedProjectKey}
        selectedLabel={props.selectedProjectLabel}
        onChange={props.onProjectChange}
      />
      {filtered ? (
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt("Reset thread filters")}
          onClick={() => {
            props.onEnvironmentChange(null);
            props.onProjectChange(null);
          }}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  );
}

export const STATUS_TAB_LABELS: Record<SidebarStatusTab, string> = {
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
      aria-label={gt("Filter threads by status")}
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
