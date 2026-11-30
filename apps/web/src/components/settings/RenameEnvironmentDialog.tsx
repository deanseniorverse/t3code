import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { ConnectionCatalogEntry } from "@t3tools/client-runtime/connection";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { useRef, useState } from "react";
import { T, useGT } from "gt-react";

import { environmentCatalog } from "~/connection/catalog";
import { m } from "~/i18n/messages";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { stackedThreadToast, toastManager } from "../ui/toast";

const NICKNAME_MAX_LENGTH = 64;

// Fork: the name is this device's nickname for the environment (FORK.md #12), so it
// works for relay and platform environments too, and blank goes back to the saved label.
// The popup unmounts when closed, so each open starts from the current nickname.
function RenameEnvironmentForm({
  environmentId,
  entry,
  onSaveStart,
}: {
  readonly environmentId: EnvironmentId;
  readonly entry: ConnectionCatalogEntry;
  readonly onSaveStart: () => () => void;
}) {
  const gt = useGT();
  const current = entry.nickname ?? "";
  const fallback = entry.target.label;
  const [nickname, setNicknameDraft] = useState(current);
  const [saving, setSaving] = useState(false);
  const setEnvironmentNickname = useAtomCommand(environmentCatalog.setNickname);
  const trimmed = nickname.trim();
  const canSave = !saving && trimmed !== current;

  const save = async () => {
    if (!canSave) return;
    const onDone = onSaveStart();
    setSaving(true);
    const result = await setEnvironmentNickname({
      environmentId,
      nickname: trimmed === "" ? null : trimmed,
    });
    setSaving(false);
    if (result._tag === "Success") {
      onDone();
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt("Could not rename environment"),
        description:
          error instanceof Error
            ? (thrownErrorMessage(error, m) ?? error.message)
            : gt("The name was not saved."),
      }),
    );
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>Rename environment</T>
        </DialogTitle>
        <DialogDescription>
          {gt("The new name shows on this device only. Leave it blank to use {fallback}.", {
            fallback,
          })}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="grid gap-1.5">
          <Label htmlFor="environment-nickname">
            <T>Name</T>
          </Label>
          <Input
            id="environment-nickname"
            placeholder={fallback}
            value={nickname}
            maxLength={NICKNAME_MAX_LENGTH}
            onChange={(event) => setNicknameDraft(event.target.value)}
            disabled={saving}
            autoFocus
          />
        </div>
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          <T>Cancel</T>
        </DialogClose>
        <Button type="submit" disabled={!canSave}>
          {saving ? gt("Saving…") : gt("Save")}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function RenameEnvironmentDialog({
  open,
  onOpenChange,
  environmentId,
  entry,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly environmentId: EnvironmentId;
  readonly entry: ConnectionCatalogEntry;
}) {
  const openingRef = useRef(0);
  const handleOpenChange = (nextOpen: boolean) => {
    openingRef.current += 1;
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogPopup className="max-w-md">
        <RenameEnvironmentForm
          environmentId={environmentId}
          entry={entry}
          onSaveStart={() => {
            const opening = openingRef.current;
            return () => {
              if (openingRef.current === opening) handleOpenChange(false);
            };
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}
