import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { AsyncResult, Atom } from "effect/reactivity";

import * as EnvironmentRegistry from "../connection/registry.ts";
import { visitThread, type VisitThreadInput } from "../operations/commands.ts";
import { parseThreadKey, threadKey } from "./entities.ts";
import * as EnvironmentSessions from "./environmentSessions.ts";
import * as EnvironmentShells from "./environmentShells.ts";
import { type AtomCommand, runAtomCommand } from "./runtime.ts";
import { selectThreadShell } from "./threadShell.ts";
import { type ThreadOpenLedger, ThreadOpens } from "./threadSearch.ts";

const IDLE_TRACKER: Atom.Atom<void> = Atom.make(undefined).pipe(
  Atom.withLabel("thread-visit-tracker:idle"),
);

interface VisitedShell {
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly updatedAt: string;
  readonly lastVisitedAt?: string | null | undefined;
  readonly latestRun: { readonly completedAt: string | null } | null;
  /**
   * When a scheduled wake the user is looking at took effect. A wake later
   * than `updatedAt` is an update the server never sent, so the watermark
   * advances to it.
   */
  readonly wokeAt?: string | null | undefined;
}

export interface ThreadVisitTrackerOptions {
  readonly threadOpens: ThreadOpenLedger;
  readonly threadShellAtom: (ref: ScopedThreadRef) => Atom.Atom<VisitedShell | null>;
  readonly sessionGenerationAtom: (environmentId: EnvironmentId) => Atom.Atom<number>;
  readonly visit: AtomCommand<
    { readonly environmentId: EnvironmentId; readonly input: VisitThreadInput },
    unknown,
    unknown
  >;
  /**
   * Servers without visit tracking leave `lastVisitedAt` undefined; a client
   * that keeps its own watermark for them records the visit here instead.
   */
  readonly markLocalVisit?: (ref: ScopedThreadRef, visitedAt: string) => void;
  /**
   * Whether the user can see the thread right now. While false, nothing is
   * recorded; the open and the watermark catch up when it turns true.
   */
  readonly viewingAtom?: Atom.Atom<boolean>;
}

interface ThreadVisitTrackerHooks {
  readonly ref: ScopedThreadRef;
  readonly threadOpens: ThreadOpenLedger;
  readonly now: () => number;
  readonly shell: () => VisitedShell | null;
  readonly sessionGeneration: () => number;
  readonly viewing: () => boolean;
  /** Sends the visit; `done` hears whether the server accepted it. */
  readonly send: (
    target: { readonly environmentId: EnvironmentId; readonly input: VisitThreadInput },
    done: (accepted: boolean) => void,
  ) => void;
  /** Runs `retry` once, when a session after `generation` starts. */
  readonly onNextSession: (generation: number, retry: () => void) => void;
  readonly markLocalVisit?: ((ref: ScopedThreadRef, visitedAt: string) => void) | undefined;
}

/**
 * Fork-only (FORK.md #9): the visit is sent when the user leaves the thread, not while it is open,
 * so it keeps its status and place in the list while they look. `update` runs whenever the shell,
 * the session generation or the viewing flag changes; `stop` is the leave.
 */
function startThreadVisitTracker(hooks: ThreadVisitTrackerHooks) {
  const { ref } = hooks;
  // Showing the thread is the open, whether or not its shell has arrived.
  // A palette pick already sent the open with its query.
  const openPending = hooks.threadOpens.claim(ref.environmentId, ref.threadId, hooks.now());
  let held: { readonly shell: VisitedShell; readonly visitedAt: string } | null = null;
  let heldLocally: string | null = null;
  let seenLastVisitedAtMs: number | null = null;
  // A mark-unread on the open thread stays until newer activity lands.
  let unreadThroughMs: number | null = null;

  const onShell = (shell: VisitedShell | null) => {
    if (shell === null) return;
    if (!hooks.viewing()) return;
    const shellUpdatedAtMs = Date.parse(shell.updatedAt);
    if (Number.isNaN(shellUpdatedAtMs)) return;
    const wokeAtMs = shell.wokeAt ? Date.parse(shell.wokeAt) : NaN;
    const wakeIsLatest = wokeAtMs > shellUpdatedAtMs;
    const visitedAt = wakeIsLatest && shell.wokeAt ? shell.wokeAt : shell.updatedAt;
    const updatedAtMs = wakeIsLatest ? wokeAtMs : shellUpdatedAtMs;
    if (shell.lastVisitedAt === undefined) {
      heldLocally = visitedAt;
      return;
    }
    const lastVisitedAtMs = shell.lastVisitedAt ? Date.parse(shell.lastVisitedAt) : NaN;
    const previousLastVisitedAtMs = seenLastVisitedAtMs;
    seenLastVisitedAtMs = Number.isNaN(lastVisitedAtMs) ? null : lastVisitedAtMs;
    // Nothing is sent while the thread is open, so a watermark that changes and still
    // trails the thread's activity was rewound on purpose.
    if (
      previousLastVisitedAtMs !== null &&
      seenLastVisitedAtMs !== null &&
      seenLastVisitedAtMs !== previousLastVisitedAtMs &&
      seenLastVisitedAtMs < updatedAtMs
    ) {
      unreadThroughMs = Math.max(unreadThroughMs ?? 0, updatedAtMs);
    }
    if (unreadThroughMs !== null && updatedAtMs <= unreadThroughMs) {
      held = null;
      return;
    }
    const alreadyVisited = !Number.isNaN(lastVisitedAtMs) && lastVisitedAtMs >= updatedAtMs;
    held = alreadyVisited && !openPending ? null : { shell, visitedAt };
  };

  const send = (visit: NonNullable<typeof held>, opened: boolean, retry: boolean) => {
    const generation = hooks.sessionGeneration();
    hooks.send(
      {
        environmentId: visit.shell.environmentId,
        input: {
          threadId: visit.shell.id,
          visitedAt: visit.visitedAt,
          ...(opened ? { opened: true } : {}),
        },
      },
      (accepted) => {
        if (accepted || !retry) return;
        hooks.onNextSession(generation, () => {
          if (hooks.shell()?.lastVisitedAt !== visit.shell.lastVisitedAt) return;
          send(visit, opened, false);
        });
      },
    );
  };

  return {
    update: () => onShell(hooks.shell()),
    stop: () => {
      hooks.threadOpens.release(ref.environmentId, ref.threadId);
      if (heldLocally !== null) hooks.markLocalVisit?.(ref, heldLocally);
      if (held !== null) send(held, openPending, true);
    },
  };
}

/**
 * While mounted and `viewingAtom` holds, a tracker counts as the user viewing the thread.
 * The visit is sent when they leave, so a thread keeps its status and place in the list
 * while it is open; a quick look at a Done thread is not lost to a jump. A visit
 * that fails is sent once more on the next session, unless the watermark moved meanwhile.
 */
export function createThreadVisitTracker(options: ThreadVisitTrackerOptions) {
  const family = Atom.family((key: string) => {
    const ref = parseThreadKey(key);
    return Atom.make((get) => {
      const registry = get.registry;
      const shellAtom = options.threadShellAtom(ref);
      const sessionGenerationAtom = options.sessionGenerationAtom(ref.environmentId);
      const { viewingAtom } = options;
      const tracker = startThreadVisitTracker({
        ref,
        threadOpens: options.threadOpens,
        // oxlint-disable-next-line effecttsgo/global-date -- Atom subscriptions run outside an Effect runtime
        now: () => Date.now(),
        shell: () => registry.get(shellAtom),
        sessionGeneration: () => registry.get(sessionGenerationAtom),
        viewing: () => viewingAtom === undefined || registry.get(viewingAtom),
        send: (target, done) => {
          void runAtomCommand(registry, options.visit, target, { reportFailure: false }).then(
            (result) => done(!AsyncResult.isFailure(result)),
          );
        },
        onNextSession: (generation, retry) => {
          const unsubscribe = registry.subscribe(sessionGenerationAtom, (next) => {
            if (next === generation) return;
            unsubscribe();
            retry();
          });
        },
        markLocalVisit: options.markLocalVisit,
      });
      get.addFinalizer(tracker.stop);
      // `subscribe`, not `get`: a rebuild would reset this state on every streaming tick.
      get.subscribe(shellAtom, tracker.update, { immediate: true });
      if (viewingAtom) get.subscribe(viewingAtom, tracker.update);
    }).pipe(Atom.withLabel(`thread-visit-tracker:${key}`));
  });
  return (ref: ScopedThreadRef | null) => (ref === null ? IDLE_TRACKER : family(threadKey(ref)));
}

/**
 * Whether the user can see the app right now, such as a visible, focused document. Without it
 * the open thread always counts as seen.
 */
export class ThreadViewing extends Context.Service<
  ThreadViewing,
  {
    /** The current value, then each change. */
    readonly changes: Stream.Stream<boolean>;
  }
>()("@t3tools/client-runtime/state/threadVisits/ThreadViewing") {}

/** The visit tracker as a service, for clients that read client-runtime without atoms. */
export class ThreadVisits extends Context.Service<
  ThreadVisits,
  {
    /**
     * While this runs, the user is viewing the thread, as long as `ThreadViewing` holds. The open
     * and the latest watermark are sent when it ends.
     */
    readonly track: (ref: ScopedThreadRef) => Effect.Effect<never>;
  }
>()("@t3tools/client-runtime/state/threadVisits") {}

const sameValue = <A>(left: A, right: A) => left === right;

const make = Effect.gen(function* () {
  const shells = yield* EnvironmentShells.EnvironmentShells;
  const sessions = yield* EnvironmentSessions.EnvironmentSessions;
  const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
  const threadOpens = yield* ThreadOpens;
  const viewing = yield* Effect.serviceOption(ThreadViewing);
  // The visit goes out as the tracking ends, so it belongs to the service, not the thread.
  const runSent = yield* FiberSet.makeRuntime<SecureRandom.SecureRandom>();
  return ThreadVisits.of({
    track: Effect.fn("ThreadVisits.track")(function* (ref) {
      const clock = yield* Clock.Clock;
      const latest = {
        shell: null as VisitedShell | null,
        generation: 0,
        viewing: Option.isNone(viewing),
      };
      const tracker = startThreadVisitTracker({
        ref,
        threadOpens,
        shell: () => latest.shell,
        sessionGeneration: () => latest.generation,
        viewing: () => latest.viewing,
        now: () => clock.currentTimeMillisUnsafe(),
        // A cached shell can arrive before the socket does, so the visit waits for the session.
        send: (target, done) => {
          runSent(
            sessions.transportSession(target.environmentId).pipe(
              Stream.filter(Option.isSome),
              Stream.runHead,
              Effect.andThen(registry.run(target.environmentId, visitThread(target.input))),
              Effect.exit,
              Effect.map((exit) => done(Exit.isSuccess(exit))),
            ),
          );
        },
        onNextSession: (generation, retry) => {
          runSent(
            sessions.sessionGeneration(ref.environmentId).pipe(
              Stream.filter((next) => next !== generation),
              Stream.runHead,
              Effect.andThen(Effect.sync(retry)),
            ),
          );
        },
      });
      const follow = <A>(stream: Stream.Stream<A>, set: (value: A) => void) =>
        stream.pipe(
          Stream.changesWith(sameValue),
          Stream.runForEach((value) =>
            Effect.sync(() => {
              set(value);
              tracker.update();
            }),
          ),
        );
      return yield* Effect.all(
        [
          follow(
            shells
              .changes(ref.environmentId)
              .pipe(
                Stream.map((state) => selectThreadShell(Option.getOrNull(state.snapshot), ref)),
              ),
            (shell) => {
              latest.shell = shell;
            },
          ),
          follow(sessions.sessionGeneration(ref.environmentId), (generation) => {
            latest.generation = generation;
          }),
          Option.match(viewing, {
            onNone: () => Effect.void,
            onSome: (service) =>
              follow(service.changes, (value) => {
                latest.viewing = value;
              }),
          }),
        ],
        { concurrency: "unbounded", discard: true },
      ).pipe(Effect.andThen(Effect.never), Effect.ensuring(Effect.sync(tracker.stop)));
    }, Effect.scoped),
  });
});

export const layer = Layer.effect(ThreadVisits, make);
