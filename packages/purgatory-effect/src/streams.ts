import type { Readable, Writable } from "node:stream";

import type { OutputText } from "@ueberbrot/purgatory";
import { Effect, Sink, Stream } from "effect";

import { errorOf } from "./error.ts";

// WARNING: An iterator only returns after its next value has come, so whatever makes the values has to stop first.
export const streamOf = <Value>(
  begin: (signal: AbortSignal) => AsyncIterable<Value>
) => {
  const values: AsyncIterable<Value> = {
    [Symbol.asyncIterator]: () => {
      const stop = new AbortController();
      const iterator = begin(stop.signal)[Symbol.asyncIterator]();

      return {
        next: async () => await iterator.next(),
        return: async () => {
          stop.abort();
          const last = await iterator.return?.();

          return last ?? { done: true, value: null };
        },
      };
    },
  };

  return Stream.fromAsyncIterable(values, errorOf);
};

const endWith = (readable: Readable, signal: AbortSignal) => {
  signal.addEventListener("abort", () => {
    readable.destroy();
  });
};

export const textOf = (output: OutputText) =>
  streamOf((signal) => {
    endWith(output, signal);

    return output;
  });

// WARNING: A command that ended takes no input, and an endless stream would never notice.
export const inputOf = (stdin: Writable) =>
  Sink.forEachWhileArray((parts: readonly (string | Uint8Array)[]) =>
    Effect.callback<boolean>((resume) => {
      for (const part of parts.slice(0, -1)) {
        stdin.write(part);
      }

      stdin.write(parts.at(-1) ?? "", (problem) => {
        resume(Effect.succeed(!problem));
      });
    })
  ).pipe(
    Sink.ensuring(
      Effect.sync(() => {
        stdin.end();
      })
    )
  );
