"use client";

import { createContext, useActionState, useContext, useState, useTransition } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import type { FormState } from "@/app/admin/crm/actions";
import { cn } from "@/lib/utils";

export type ScoutFormAction = (prev: FormState, fd: FormData) => Promise<FormState>;

/** The newest outcome, and how many saves have worked since the page was opened. */
type Outcome = { result: FormState; saves: number };

const START: Outcome = { result: null, saves: 0 };
const NO_ANSWER = "No answer came back, so this may not have been saved. Check your signal, reload the page, and look before trying again.";

/** Which button is being worked on right now ("" for the plain Save button), or null when nothing is running. */
const BusyContext = createContext<string | null>(null);

/** Next uses thrown signals to move between pages. Those must carry on; anything else is a save that did not get through. */
function isPageSignal(err: unknown): boolean {
  if (typeof err !== "object" || err === null || !("digest" in err)) return false;
  const digest = (err as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.startsWith("NEXT_");
}

/**
 * The form used on the Scout Settings and Routes screens.
 *
 * It works like the admin's other forms: the action RETURNS what happened and
 * the answer shows under the buttons, so a refused save never lands on an
 * error page and never wipes what was typed. Three things are different:
 *
 *  - The answer may be several lines. The first line says what happened, each
 *    line after it is one thing to fix, shown as a list.
 *  - After a save that worked, the boxes are drawn again from what is now
 *    saved (a time typed as 6:45 shows as 06:45, a reset shows the starting
 *    values). `stamp` is a short fingerprint of the saved values: the boxes are
 *    also drawn again whenever it changes.
 *  - A button may ask "are you sure" on its own (`confirm` on ScoutSubmit), so
 *    Save and Reset can sit in the same form.
 */
export function ScoutForm({
  action,
  stamp,
  children,
  footer,
  className,
  bodyClassName,
}: {
  action: ScoutFormAction;
  stamp: string;
  /** The boxes. Drawn again from the saved values after every save that worked. */
  children: React.ReactNode;
  /** The buttons. Kept in place so the button just pressed keeps the focus. */
  footer: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  const [outcome, send] = useActionState(async (prev: Outcome, fd: FormData): Promise<Outcome> => {
    try {
      const result = await action(prev.result, fd);
      return { result, saves: prev.saves + (result?.ok ? 1 : 0) };
    } catch (err) {
      if (isPageSignal(err)) throw err;
      return { result: { ok: false, message: NO_ANSWER }, saves: prev.saves };
    }
  }, START);
  const [pending, start] = useTransition();
  const [pressed, setPressed] = useState("");
  const result = outcome.result;

  return (
    <form
      className={className}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        const fd = new FormData(e.currentTarget, submitter);
        const question = submitter instanceof HTMLElement ? submitter.dataset.confirm : undefined;
        // "Ask only when this box is ticked": a box that is not ticked is not in the form at all.
        const onlyWhen = submitter instanceof HTMLElement ? submitter.dataset.confirmWhen : undefined;
        if (question && (!onlyWhen || fd.has(onlyWhen)) && !window.confirm(question)) return;
        setPressed(submitter instanceof HTMLButtonElement ? submitter.value : "");
        start(() => send(fd));
      }}
    >
      <BusyContext.Provider value={pending ? pressed : null}>
        <div key={`${outcome.saves}:${stamp}`} className={bodyClassName}>
          {children}
        </div>
        {footer}
      </BusyContext.Provider>
      {result && !pending && <OutcomeLines result={result} />}
    </form>
  );
}

function OutcomeLines({ result }: { result: NonNullable<FormState> }) {
  const lines = result.message.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  const head = lines[0] ?? (result.ok ? "Saved." : "Not saved.");
  const rest = lines.slice(1);
  return (
    <div
      role={result.ok ? "status" : "alert"}
      className={cn(
        "mt-3 rounded-lg border px-3 py-2.5 text-[13px] leading-snug",
        result.ok ? "border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-100" : "border-rose-400/30 bg-rose-400/[0.07] text-rose-100",
      )}
    >
      <p className="flex items-start gap-2 font-medium">
        {result.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
        <span className="min-w-0">{head}</span>
      </p>
      {rest.length > 0 && (
        <ul className="mt-2 list-disc space-y-1.5 pl-7">
          {rest.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A button that sends the form it sits in. `intent` tells the action which
 * button was pressed (left out for the plain Save button). `confirm` is the
 * question asked before the form is sent; with `confirmWhen` it is only asked
 * when the tick box of that name is ticked.
 */
export function ScoutSubmit({
  children,
  className,
  intent,
  confirm,
  confirmWhen,
}: {
  children: React.ReactNode;
  className?: string;
  intent?: string;
  confirm?: string;
  confirmWhen?: string;
}) {
  const busy = useContext(BusyContext);
  const mine = busy !== null && busy === (intent ?? "");
  return (
    <button
      type="submit"
      name={intent ? "intent" : undefined}
      value={intent ?? ""}
      data-confirm={confirm}
      data-confirm-when={confirmWhen}
      disabled={busy !== null}
      className={cn(className, busy !== null && "opacity-70")}
    >
      {mine && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}
