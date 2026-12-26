const STOPPING_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"] as const;

export const interruptedBySignal = (): AbortSignal => {
  const interrupted = new AbortController();
  for (const signal of STOPPING_SIGNALS) {
    process.on(signal, () => interrupted.abort());
  }
  return interrupted.signal;
};

export const untilAborted = (interrupted: AbortSignal) =>
  new Promise<undefined>((resolve) => {
    const keepProcessAlive = setInterval(() => {}, 60_000);
    const finish = () => {
      clearInterval(keepProcessAlive);
      resolve(undefined);
    };
    interrupted.addEventListener("abort", finish);
    if (interrupted.aborted) {
      finish();
    }
  });
