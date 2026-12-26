import { interruptedBySignal, untilAborted } from "./interruption";

type Running = {
  readonly exited: () => Promise<string>;
  readonly stop: () => Promise<void>;
};

const howToStop = (leftByKill9: string) =>
  `止める: Ctrl-C。background なら kill ${process.pid} (kill -9 は ${leftByKill9} を残す)`;

export const runUntilStopped = async <R extends Running>(
  start: (interrupted: AbortSignal) => Promise<R>,
  announce: (running: R) => {
    readonly guide: string;
    readonly leftByKill9: string;
    readonly end?: () => void;
  },
) => {
  const interrupted = interruptedBySignal();

  const serve = async () => {
    const running = await start(interrupted);
    await using ending = new AsyncDisposableStack();
    ending.defer(running.stop);
    const { guide, leftByKill9, end = () => {} } = announce(running);
    ending.defer(end);
    console.log(`\n${guide}\n${howToStop(leftByKill9)}`);
    const failure = await Promise.race([
      untilAborted(interrupted),
      running.exited(),
    ]);
    if (failure !== undefined) {
      throw new Error(failure);
    }
  };

  await serve().catch((error) => {
    if (!interrupted.aborted) {
      throw error;
    }
  });
};
