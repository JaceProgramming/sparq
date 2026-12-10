import { type ReactNode, useId } from "react";
import type { Segment } from "../lib/report-model.ts";

/** Who a line belongs to. The mark's colour and its spoken name say the same thing. */
export type Speaker = "examiner" | "learner";

const NAME: Record<Speaker, string> = { examiner: "Examiner", learner: "You" };

export function Mark({ speaker, busy = false, live = false }: { speaker: Speaker; busy?: boolean; live?: boolean }) {
  const classes = ["mark", speaker === "learner" ? "mark--voice" : "", busy ? "mark--busy" : "", live ? "mark--live" : ""].filter(Boolean).join(" ");
  return (
    <span className={classes}>
      <span className="sr-only">{NAME[speaker]}</span>
    </span>
  );
}

/**
 * One row of the page: the margin on the left, the text on the right. `turn`
 * is the number in the margin and `mark` the speaker mark on the margin line.
 */
export function Row({
  turn,
  mark,
  ruled = false,
  live = false,
  id,
  children,
}: {
  turn?: number | null;
  mark?: ReactNode;
  ruled?: boolean;
  live?: boolean;
  id?: string;
  children: ReactNode;
}) {
  const classes = ["row", ruled ? "row--ruled" : "", live ? "row--live" : ""].filter(Boolean).join(" ");
  return (
    <div className={classes} id={id}>
      <div className="gutter">
        {turn ?? null}
        {mark}
      </div>
      <div className="body">{children}</div>
    </div>
  );
}

/**
 * The system speaking: a yellow strip with what happened, what is kept and what can be done. It is a status
 * region unless `live` is false: where the page already has a region that stays in place and says the same
 * words, or moves focus to the strip's button, which carries the sentence as its group's name.
 */
export function Notice({ children, actions, live = true }: { children: ReactNode; actions?: ReactNode; live?: boolean }) {
  const said = useId();
  return (
    <div className="strip" data-surface="notice" role={live ? "status" : undefined}>
      <p id={said}>{children}</p>
      {/* Focus may land on a button here before the sentence is read. The group carries the sentence as its name. */}
      {actions ? (
        <div className="strip-actions" role="group" aria-labelledby={said}>
          {actions}
        </div>
      ) : null}
    </div>
  );
}

/** A learner turn as it was said, with the flagged phrases underlined. Nothing in it is changed. */
export function Said({ segments }: { segments: Segment[] }) {
  return (
    <p className="record">
      {segments.map((segment, index) =>
        segment.mark ? (
          <span className={`m-${segment.mark}`} key={index}>
            {segment.text}
          </span>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </p>
  );
}

/** A date and time in the reader's own zone. The server cannot know it, so the two renders may differ. */
export function LocalTime({ iso }: { iso: string }) {
  const date = new Date(iso);
  const text = Number.isNaN(date.getTime())
    ? iso
    : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {text}
    </time>
  );
}
