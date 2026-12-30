import { PurgatoryError as Refusal } from "@ueberbrot/purgatory";
import type { PurgatoryErrorCode } from "@ueberbrot/purgatory";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";

type FixedWord<Code> = Code extends string
  ? string extends Code
    ? never
    : Code
  : never;

/** The fixed words that say why Purgatory refused something. `PurgatoryErrorCode` explains each of them. */
export type PurgatoryReasonTag = FixedWord<PurgatoryErrorCode>;

interface Because<Tag extends PurgatoryReasonTag> {
  readonly _tag: Tag;
  /** What to do about it, if Purgatory knows that. */
  readonly fix?: string;
  readonly message: string;
}

/** Why something failed. `Effect.catchReason` and `Effect.catchReasons` tell the reasons apart by their `_tag`. */
export type PurgatoryReason = {
  [Tag in PurgatoryReasonTag]: Because<Tag>;
}[PurgatoryReasonTag];

const because =
  <const Tag extends PurgatoryReasonTag>(tag: Tag) =>
  (said: Omit<Because<Tag>, "_tag">) => ({ ...said, _tag: tag });

const REASONS = {
  ambiguous_sandbox: because("ambiguous_sandbox"),
  bad_branch: because("bad_branch"),
  bad_log: because("bad_log"),
  bad_settings: because("bad_settings"),
  cannot_copy: because("cannot_copy"),
  conflict: because("conflict"),
  git_failed: because("git_failed"),
  misuse: because("misuse"),
  no_log: because("no_log"),
  no_login: because("no_login"),
  not_agreed: because("not_agreed"),
  not_for_branch: because("not_for_branch"),
  nothing_to_accept: because("nothing_to_accept"),
  partly_accepted: because("partly_accepted"),
  project_changed: because("project_changed"),
  review_outdated: because("review_outdated"),
  sandbox_unavailable: because("sandbox_unavailable"),
  setup_failed: because("setup_failed"),
  still_running: because("still_running"),
  stopped: because("stopped"),
  system_failed: because("system_failed"),
  too_much_output: because("too_much_output"),
  unknown_answer: because("unknown_answer"),
  unknown_sandbox: because("unknown_sandbox"),
  unreviewed_commits: because("unreviewed_commits"),
  vm_not_ready: because("vm_not_ready"),
} satisfies {
  [Tag in PurgatoryReasonTag]: (
    said: Omit<Because<Tag>, "_tag">
  ) => Because<Tag>;
};

const isTag = (code: string): code is PurgatoryReasonTag =>
  Object.hasOwn(REASONS, code);

const reasonOf = (cause: unknown) => {
  if (!(cause instanceof Refusal)) {
    const message = cause instanceof Error ? cause.message : String(cause);

    return cause instanceof SyntaxError
      ? REASONS.unknown_answer({ message })
      : REASONS.system_failed({ message });
  }

  const { code = "", fix, message } = cause;
  const reason = isTag(code) ? REASONS[code] : REASONS.unknown_answer;

  return reason(fix === undefined ? { message } : { fix, message });
};

/** What Purgatory says when it refuses something, or when it could not run. Its `reason` tells why. */
export class PurgatoryError extends Data.TaggedError("PurgatoryError")<{
  /** The original error. */
  readonly cause: unknown;
  readonly message: string;
  readonly reason: PurgatoryReason;
}> {}

export const errorOf = (cause: unknown) => {
  const reason = reasonOf(cause);

  return new PurgatoryError({ message: reason.message, cause, reason });
};

// WARNING: An interrupted effect has to wait for its work, or else what comes next finds the sandbox busy.
export const attempt = <Result>(
  work: (signal: AbortSignal) => Promise<Result>
) =>
  Effect.callback<Result, PurgatoryError>((resume) => {
    const stop = new AbortController();

    const settle = async () => {
      try {
        resume(Effect.succeed(await work(stop.signal)));
      } catch (error) {
        resume(Effect.fail(errorOf(error)));
      }
    };

    const settled = settle();

    return Effect.promise(async () => {
      stop.abort();
      await settled;
    });
  });
