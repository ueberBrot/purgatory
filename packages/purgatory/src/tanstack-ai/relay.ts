import { once } from "node:events";
import { createServer, request } from "node:http";

const HERE = "127.0.0.1";
const PLACE = /^\/(?<port>\d+)(?<rest>\/.*)$/u;

/** A virtual machine gets its ports when it starts, so this one leads to servers of the app that start later. */
export const startRelay = async () => {
  const open = new Set<number>();

  const server = createServer((asked, answer) => {
    const giveUp = () => {
      answer.destroy();
    };

    const { port = "", rest } = PLACE.exec(asked.url ?? "")?.groups ?? {};

    if (!open.has(Number(port))) {
      answer.writeHead(404).end();

      return;
    }

    const onward = request(
      {
        headers: asked.headers,
        host: HERE,
        method: asked.method,
        path: rest,
        port,
      },
      (answered) => {
        answer.writeHead(answered.statusCode ?? 502, answered.headers);
        answered.on("error", giveUp).pipe(answer);
      }
    );

    answer.on("close", () => {
      onward.destroy();
    });

    asked.pipe(onward.on("error", giveUp));
  });

  server.listen(0, HERE).unref();
  await once(server, "listening");
  const address = server.address();
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Node.js gives a string only for a socket file.
  const own = typeof address === "object" ? (address?.port ?? 0) : 0;

  return {
    close: (port: number) => {
      open.delete(port);
    },
    end: () => {
      server.close();
      server.closeAllConnections();
    },
    open: (port: number) => {
      open.add(port);
    },
    port: own,
    urlOf: ({ pathname, port }: URL) =>
      `http://${HERE}:${own}/${port}${pathname}`,
  };
};

export type Relay = Awaited<ReturnType<typeof startRelay>>;
