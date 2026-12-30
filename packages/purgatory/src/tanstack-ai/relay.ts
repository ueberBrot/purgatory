import { once } from "node:events";
import { createServer, request } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

const HERE = "127.0.0.1";
const PLACE = /^\/(?<port>\d+)(?<rest>\/.*)$/u;

const forward = (
  asked: IncomingMessage,
  answer: ServerResponse,
  port: string,
  rest: string
) => {
  const giveUp = () => {
    answer.destroy();
  };

  // WARNING: Node.js throws when a request without a chunked body has this one, and then the whole app would end.
  const { trailer: _, ...headers } = asked.headers;

  const onward = request(
    { headers, port, host: HERE, method: asked.method, path: rest },
    (answered) => {
      answer.writeHead(answered.statusCode ?? 502, answered.headers);
      answer.flushHeaders();
      answered.on("error", giveUp).pipe(answer);
    }
  );

  answer.on("close", () => {
    onward.destroy();
  });

  onward.on("error", giveUp);
  // WARNING: What Node.js refuses in the headers has to be thrown here, not in an event.
  onward.flushHeaders();
  asked.pipe(onward);
};

/** A virtual machine gets its ports when it starts, so this one leads to servers of the app that start later. */
export const startRelay = async () => {
  const open = new Set<number>();

  const server = createServer((asked, answer) => {
    const { port = "", rest = "" } = PLACE.exec(asked.url ?? "")?.groups ?? {};

    if (!open.has(Number(port))) {
      answer.writeHead(404).end();

      return;
    }

    try {
      forward(asked, answer, port, rest);
    } catch {
      answer.writeHead(400).end();
    }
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
