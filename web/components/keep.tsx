"use client";

import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { NOT_SAVED } from "../lib/copy.ts";
import { downloadText } from "../lib/download.ts";
import { exportRounds, getRounds } from "../lib/rounds.ts";
import { useRoundsUnsaved } from "./hooks.ts";
import { Notice, Row } from "./parts.tsx";

/** Every round in this browser as one file, named for the day it was made. */
export function ExportButton({ disabled = false }: { disabled?: boolean }) {
  const save = () => {
    const now = new Date().toISOString();
    downloadText(`sparq-rounds-${now.slice(0, 10)}.json`, exportRounds(getRounds(), now));
  };
  return (
    <button className="btn" type="button" disabled={disabled} onClick={save}>
      Export my data
    </button>
  );
}

/** The browser refused the write. Shown on every screen, because the rounds go when the tab does. */
export function UnsavedNotice() {
  const unsaved = useRoundsUnsaved();
  if (!unsaved) return null;
  return (
    <Row>
      <Notice actions={<ExportButton />}>{NOT_SAVED}</Notice>
    </Row>
  );
}

/**
 * A delete that asks once more in the place where it was pressed (docs/UX_GUIDE.md, section 15).
 * No dialog covers the screen. Focus follows the question and comes back if the answer is to keep.
 */
export function ConfirmDelete({
  label,
  question,
  disabled = false,
  onDelete,
  after,
}: {
  label: string;
  question: ReactNode;
  disabled?: boolean;
  onDelete: () => void;
  /** Where focus goes when the delete leaves this button switched off. */
  after?: RefObject<HTMLElement | null>;
}) {
  const [asking, setAsking] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (asked.current) {
      // A button that is switched off cannot hold focus, and focus is not left on nothing.
      if (opener.current && !opener.current.disabled) opener.current.focus();
      else after?.current?.focus();
    }
    asked.current = asking;
  }, [asking, after]);

  if (!asking) {
    return (
      <button className="btn btn--quiet" type="button" ref={opener} disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <Notice
      actions={
        <>
          <button className="btn" type="button" ref={keep} onClick={() => setAsking(false)}>
            Keep
          </button>
          <button
            className="btn btn--quiet"
            type="button"
            onClick={() => {
              onDelete();
              setAsking(false);
            }}
          >
            Delete
          </button>
        </>
      }
    >
      {question}
    </Notice>
  );
}
