// Fork-only: the chat header's pin toggle, so a thread the pin filter hides can still be pinned.
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";

export interface ThreadPinToggleState {
  readonly pinned: boolean;
  readonly label: string;
}

export function resolveThreadPinToggle(
  input: {
    readonly isServerThread: boolean;
    readonly thread: { readonly pinnedAt?: string | null | undefined } | null;
    readonly pinningSupported: boolean;
    readonly canOperate: boolean;
  },
  resolve: MessageResolver = mSource,
): ThreadPinToggleState | null {
  if (!input.isServerThread || input.thread === null) return null;
  if (!input.pinningSupported || !input.canOperate) return null;
  const pinned = input.thread.pinnedAt != null;
  return { pinned, label: pinned ? resolve(msg("Unpin thread")) : resolve(msg("Pin thread")) };
}
