import { connect } from "node:net";

const isListenedOn = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host, port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });

export const requireUnused = async (url: string) => {
  const port = Number(new URL(url).port);
  for (const loopback of ["127.0.0.1", "::1"]) {
    if (await isListenedOn(loopback, port)) {
      throw new Error(
        `port ${port} を別の process が使っている (${loopback})。止めてから流す`,
      );
    }
  }
};
