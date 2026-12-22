import { it as effectIt } from "@effect/vitest";
import {
  EnvironmentId,
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2ShellStreamItem,
  ThreadId,
  type OrchestrationV2Command,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as TestClock from "effect/testing/TestClock";
import { Atom, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

import type { VisitThreadInput } from "../operations/commands.ts";
import { recordRpcStream } from "../../testkit/story/Runner.ts";
import * as Story from "../../testkit/story/Story.ts";
import * as EnvironmentShells from "./environmentShells.ts";
import { v2ShellSnapshot, v2ThreadShell } from "./orchestrationV2TestFixtures.ts";
import { makeThreadOpenLedger, ThreadOpens } from "./threadSearch.ts";
import { createThreadVisitTracker, layer, ThreadViewing, ThreadVisits } from "./threadVisits.ts";

const environmentId = EnvironmentId.make("env-visits");

interface Shell {
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly updatedAt: string;
  readonly lastVisitedAt?: string | null;
  readonly latestRun: { readonly completedAt: string | null } | null;
  readonly wokeAt?: string | null;
}

// The registry disposes an unmounted atom on its next task.
async function leave(unmount: () => void) {
  unmount();
  await vi.advanceTimersByTimeAsync(0);
}

function at(seconds: number) {
  return `2026-01-01T00:00:${String(seconds).padStart(2, "0")}.000Z`;
}

function setup(threadName: string, initial: Omit<Shell, "environmentId" | "id"> | null) {
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 1) });
  const threadId = ThreadId.make(threadName);
  const ref = { environmentId, threadId };
  const shellAtom = Atom.make<Shell | null>(
    initial === null ? null : { environmentId, id: threadId, ...initial },
  );
  // Visits the server accepted; offline ones fail without reaching it.
  const visits: Array<VisitThreadInput> = [];
  const localVisits: Array<string> = [];
  let online = true;
  const attempts: Array<VisitThreadInput> = [];
  const sessionGenerationAtom = Atom.make(1);
  const viewingAtom = Atom.make(true);
  const threadOpens = makeThreadOpenLedger();
  const tracker = createThreadVisitTracker({
    threadOpens,
    threadShellAtom: () => shellAtom,
    sessionGenerationAtom: () => sessionGenerationAtom,
    viewingAtom,
    visit: {
      label: "test-visit",
      run: (_registry, value) =>
        Effect.suspend(() => {
          attempts.push(value.input);
          if (!online) return Effect.fail("disconnected");
          visits.push(value.input);
          return Effect.void;
        }),
    },
    markLocalVisit: (_ref, visitedAt) => localVisits.push(visitedAt),
  });
  const registry = AtomRegistry.make();
  return {
    ref,
    threadOpens,
    visits,
    localVisits,
    attempts,
    reconnect: () => registry.set(sessionGenerationAtom, registry.get(sessionGenerationAtom) + 1),
    mount: () => registry.mount(tracker(ref)),
    setOnline: (value: boolean) => {
      online = value;
    },
    setViewing: (value: boolean) => registry.set(viewingAtom, value),
    update: (patch: Partial<Shell>) => {
      const current = registry.get(shellAtom);
      registry.set(shellAtom, {
        environmentId,
        id: threadId,
        updatedAt: at(0),
        latestRun: null,
        ...current,
        ...patch,
      });
    },
    [Symbol.dispose]: () => vi.useRealTimers(),
  };
}

it("sends nothing while the thread is open, then one visit with the latest activity on leaving", async () => {
  using t = setup("thread-leave", {
    updatedAt: at(10),
    lastVisitedAt: at(0),
    latestRun: { completedAt: at(10) },
  });
  const unmount = t.mount();
  t.update({ updatedAt: at(20), latestRun: { completedAt: at(20) } });
  expect(t.visits).toEqual([]);

  await leave(unmount);
  expect(t.visits).toEqual([{ threadId: t.ref.threadId, visitedAt: at(20), opened: true }]);
});

it("sends the open on leaving even when nothing new happened", async () => {
  using t = setup("thread-read", { updatedAt: at(10), lastVisitedAt: at(10), latestRun: null });
  await leave(t.mount());
  expect(t.visits).toEqual([{ threadId: t.ref.threadId, visitedAt: at(10), opened: true }]);
});

it("sends nothing on leaving when a palette pick sent the open and nothing is new", async () => {
  using t = setup("thread-palette", { updatedAt: at(10), lastVisitedAt: at(10), latestRun: null });
  t.threadOpens.claim(environmentId, t.ref.threadId, Date.UTC(2026, 0, 1));
  await leave(t.mount());
  expect(t.visits).toEqual([]);
});

it("keeps a mark-unread on the open thread until new activity lands", async () => {
  using t = setup("thread-unread", { updatedAt: at(10), lastVisitedAt: at(8), latestRun: null });
  const unmount = t.mount();
  t.update({ lastVisitedAt: at(5) });
  t.update({ updatedAt: at(30) });
  t.update({ lastVisitedAt: at(5), updatedAt: at(10) });
  await leave(unmount);
  expect(t.visits).toEqual([]);
});

it("reads the thread again when activity lands after a mark-unread", async () => {
  using t = setup("thread-unread-new", {
    updatedAt: at(10),
    lastVisitedAt: at(8),
    latestRun: null,
  });
  const unmount = t.mount();
  t.update({ lastVisitedAt: at(5) });
  t.update({ updatedAt: at(30) });
  await leave(unmount);
  expect(t.visits).toEqual([{ threadId: t.ref.threadId, visitedAt: at(30), opened: true }]);
});

it("records local visits on leaving for servers without tracking", async () => {
  using t = setup("thread-local", null);
  const unmount = t.mount();
  t.update({ updatedAt: at(10), latestRun: null });
  t.update({ updatedAt: at(11) });
  expect(t.localVisits).toEqual([]);
  await leave(unmount);
  expect(t.visits).toEqual([]);
  expect(t.localVisits).toEqual([at(11)]);
});

it("advances the watermark to a wake on leaving", async () => {
  using t = setup("thread-wake", { updatedAt: at(10), lastVisitedAt: at(0), latestRun: null });
  const unmount = t.mount();
  t.update({ wokeAt: at(15) });
  await leave(unmount);
  expect(t.visits).toEqual([{ threadId: t.ref.threadId, visitedAt: at(15), opened: true }]);
});

it("counts only activity while the thread can be seen", async () => {
  using t = setup("thread-hidden", { updatedAt: at(10), lastVisitedAt: at(0), latestRun: null });
  const unmount = t.mount();
  t.setViewing(false);
  t.update({ updatedAt: at(20) });
  await leave(unmount);
  expect(t.visits).toEqual([{ threadId: t.ref.threadId, visitedAt: at(10), opened: true }]);
});

it("sends a failed visit once more on the next session", async () => {
  using t = setup("thread-retry", { updatedAt: at(10), lastVisitedAt: at(0), latestRun: null });
  t.setOnline(false);
  await leave(t.mount());
  t.reconnect();
  await vi.advanceTimersByTimeAsync(0);
  expect(t.attempts).toHaveLength(2);
  t.setOnline(true);
  t.reconnect();
  await vi.advanceTimersByTimeAsync(0);
  expect(t.attempts).toHaveLength(2);

  using u = setup("thread-retry-ok", { updatedAt: at(10), lastVisitedAt: at(0), latestRun: null });
  u.setOnline(false);
  await leave(u.mount());
  u.setOnline(true);
  u.reconnect();
  await vi.advanceTimersByTimeAsync(0);
  expect(u.visits).toEqual([{ threadId: u.ref.threadId, visitedAt: at(10), opened: true }]);
});

it("drops a failed visit when the watermark moved before the next session", async () => {
  using t = setup("thread-retry-moved", {
    updatedAt: at(10),
    lastVisitedAt: at(0),
    latestRun: null,
  });
  t.setOnline(false);
  await leave(t.mount());
  t.update({ lastVisitedAt: at(10) });
  t.setOnline(true);
  t.reconnect();
  await vi.advanceTimersByTimeAsync(0);
  expect(t.attempts).toHaveLength(1);
});

const encodeShellStreamItem = Schema.encodeSync(Schema.toCodecJson(OrchestrationV2ShellStreamItem));

effectIt.effect("tracks a thread as a service: holds the visit until the user leaves", () => {
  const box = Story.Host.define("env-visits-service", {
    label: "Visits Box",
    httpBaseUrl: "https://env-visits-service.example.test",
  });
  const threadId = ThreadId.make("thread-service");
  const thread = { ...v2ThreadShell, id: threadId };
  let rejectNextVisit = false;

  return Story.make({ name: "thread-visits-service", hosts: [box] })(
    Story.Client.registerBearer(box),
    Story.Client.awaitConnected(box, { minGeneration: 1 }),
    Story.do("hidden and open views send nothing; leaving sends; a rejection retries", (state) =>
      Effect.gen(function* () {
        const host = state.host(box);
        const commands = yield* Queue.unbounded<OrchestrationV2Command>();
        const viewing = yield* SubscriptionRef.make(false);
        const shellStream = yield* recordRpcStream(
          host,
          ORCHESTRATION_V2_WS_METHODS.subscribeShell,
          { encode: encodeShellStreamItem },
        );
        host.setRpcHandler(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, ({ socket, request }) =>
          Effect.gen(function* () {
            yield* Queue.offer(commands, request.payload as OrchestrationV2Command);
            if (rejectNextVisit) {
              rejectNextVisit = false;
              socket.sendExitDie(request.id, "rejected");
            } else {
              socket.sendExitSuccess(request.id, { sequence: 2 });
            }
          }),
        );
        const services = yield* Layer.build(
          layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                state.runtimeLayer(),
                Layer.succeed(ThreadViewing, { changes: SubscriptionRef.changes(viewing) }),
                ThreadOpens.layer,
              ),
            ),
          ),
        );
        const visits = Context.get(services, ThreadVisits);
        const shells = Context.get(state.runtimeContext(), EnvironmentShells.EnvironmentShells);
        const sendShell = (
          sub: Effect.Success<ReturnType<typeof shellStream.take>>,
          sequence: number,
          updatedAt: string,
        ) =>
          Effect.gen(function* () {
            sub.send({
              kind: "snapshot",
              snapshot: {
                ...v2ShellSnapshot,
                snapshotSequence: sequence,
                threads: [
                  {
                    ...thread,
                    updatedAt: DateTime.makeUnsafe(updatedAt),
                    lastVisitedAt: DateTime.makeUnsafe(at(0)),
                  },
                ],
              },
            });
            yield* shells.changes(box.environmentId).pipe(
              Stream.filter((current) =>
                Option.exists(current.snapshot, (snap) => snap.snapshotSequence >= sequence),
              ),
              Stream.runHead,
            );
          });

        const tracking = yield* visits
          .track({ environmentId: box.environmentId, threadId })
          .pipe(Effect.forkScoped);
        const sub = yield* shellStream.take();
        yield* sendShell(sub, 1, at(10));
        yield* sendShell(sub, 2, at(20));
        yield* TestClock.adjust("1 second");
        expect(yield* Queue.size(commands)).toBe(0);

        yield* SubscriptionRef.set(viewing, true);
        yield* TestClock.adjust("1 minute");
        expect(yield* Queue.size(commands)).toBe(0);

        rejectNextVisit = true;
        yield* Fiber.interrupt(tracking);
        expect(yield* Queue.take(commands)).toMatchObject({
          type: "thread.visit",
          threadId,
          visitedAt: at(20),
          opened: true,
        });

        yield* Story.Client.reconnect(box, { minGeneration: 2 }).run(state);
        expect(yield* Queue.take(commands)).toMatchObject({
          type: "thread.visit",
          threadId,
          visitedAt: at(20),
          opened: true,
        });
      }),
    ),
  );
});
