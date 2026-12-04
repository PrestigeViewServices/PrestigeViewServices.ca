"use client";

import { createContext, useActionState, useContext, useEffect, useRef, useTransition } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FormState } from "@/app/admin/crm/actions";

export type CrmAction = (prev: FormState, fd: FormData) => Promise<FormState>;

const PendingContext = createContext(false);

/**
 * A form wired to a CRM server action. The action returns `{ ok, message }`
 * and this shows it under the form, so a failed save never lands the user on
 * an error page. `confirm` asks before submitting (deletes, archives).
 *
 * The action is called by hand rather than through `<form action>`, because
 * React clears a form after its action runs: a validation error would wipe
 * everything the person just typed. Here the fields are only cleared when
 * `resetOnOk` is set and the save worked.
 */
export function ActionForm({
  action,
  children,
  className,
  confirm,
  resetOnOk = false,
  quiet = false,
}: {
  action: CrmAction;
  children: React.ReactNode;
  className?: string;
  /** Question shown in a confirm box before the form is sent. */
  confirm?: string;
  resetOnOk?: boolean;
  /** Hide the success line (errors still show). For one-tap buttons. */
  quiet?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnOk) ref.current?.reset();
  }, [state, resetOnOk]);

  return (
    <form
      ref={ref}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        if (confirm && !window.confirm(confirm)) return;
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        const fd = new FormData(e.currentTarget, submitter);
        start(() => formAction(fd));
      }}
    >
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
      {state && !pending && !(state.ok && quiet) && (
        <p
          role="status"
          className={cn(
            "mt-2 flex items-start gap-1.5 text-[12.5px]",
            state.ok ? "text-emerald-300" : "text-rose-300"
          )}
        >
          {state.ok ? (
            <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
          )}
          {state.message}
        </p>
      )}
    </form>
  );
}

/** Submit button that disables itself and shows a spinner while the action runs. */
export function SubmitButton({
  children,
  className,
  name,
  value,
}: {
  children: React.ReactNode;
  className?: string;
  name?: string;
  value?: string;
}) {
  const pending = useContext(PendingContext);
  return (
    <button type="submit" name={name} value={value} disabled={pending} className={cn(className, pending && "opacity-70")}>
      {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}
