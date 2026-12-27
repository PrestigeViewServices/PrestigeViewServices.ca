"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { Button, RouteLine } from "@/components/ui2";
import { jobsFor } from "@/lib/v2/house-parts";
import {
  QUOTE_SERVICES,
  QUOTE_STEPS,
  QUOTE_STORAGE_KEY,
  TIMING_OPTIONS,
  applyQuery,
  composeSummary,
  emptyDraft,
  hasAnswers,
  parseSaved,
  questionsFor,
  serializeSaved,
  stepErrors,
  stepIndex,
  type QuoteDraft,
  type QuoteStepId,
  type StepErrors,
} from "@/lib/v2/quote-flow";
import type { Season } from "@/lib/v2/season";
import { cn } from "@/lib/utils";

export type QuoteFlowProps = {
  season: Season;
  /** From the address bar: "?service=gutter-cleaning" and "?parts=windows,gutters". */
  query: { service?: string; parts?: string };
  /** The id of the request form's section on the page, where the visitor goes to send. */
  formId: string;
};

const input =
  "block w-full rounded-xl border border-pvs-navy-600 bg-pvs-navy-900 px-4 text-base text-pvs-text-strong placeholder:text-pvs-text-faint focus-visible:outline-offset-0";
const labelText = "mb-2 block font-semibold text-pvs-text-strong";
const choice =
  "flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-pvs-navy-600 bg-pvs-navy-900 px-4 py-2 text-pvs-text-strong transition-colors duration-pvs-feedback has-[:checked]:border-pvs-sun has-[:checked]:bg-pvs-navy-800";

function readStepFromHash(): QuoteStepId | null {
  const id = window.location.hash.replace(/^#/, "");
  return QUOTE_STEPS.some((s) => s.id === id) ? (id as QuoteStepId) : null;
}

/**
 * The guided quote questions, one at a time.
 *
 * THIS SENDS NOTHING. Requests are sent only from the request form further
 * down the page (the same form the site uses everywhere). These questions help
 * a visitor say what they need, then hand them their answers as a short
 * written request to paste into that form. There is no network call in this
 * file, and it asks for no name, phone number, email or address.
 *
 * - Answers are saved on this device as they are given, and come back after a
 *   reload, the Back button, or closing the tab.
 * - Back always works: the on-screen Back, and the browser's own.
 * - Anyone can skip the questions: the request form is always on the page.
 */
export function QuoteFlow({ season, query, formId }: QuoteFlowProps) {
  const [draft, setDraft] = React.useState<QuoteDraft>(emptyDraft);
  const [step, setStep] = React.useState<QuoteStepId>("services");
  const [ready, setReady] = React.useState(false);
  const [restored, setRestored] = React.useState(false);
  const [errors, setErrors] = React.useState<StepErrors>({});
  const [done, setDone] = React.useState(false);
  const [copied, setCopied] = React.useState<"" | "yes" | "select">("");
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const summaryRef = React.useRef<HTMLTextAreaElement>(null);
  const moved = React.useRef(false);
  const queryService = query.service;
  const queryParts = query.parts;

  // Start: bring back saved answers, then add what the address bar asks for.
  React.useEffect(() => {
    let saved: ReturnType<typeof parseSaved> = null;
    try {
      saved = parseSaved(window.localStorage.getItem(QUOTE_STORAGE_KEY));
    } catch {
      saved = null;
    }
    const start = applyQuery(saved?.draft ?? emptyDraft(), { service: queryService, parts: queryParts }, season);
    // Sent here with a service or parts picked: open on the first question, so the visitor sees what is ticked.
    const asked = Boolean(queryService || queryParts);
    const wanted = readStepFromHash() ?? (asked ? "services" : saved?.step) ?? "services";
    // Never open past the one question that must be answered.
    const startStep = start.services.length === 0 ? "services" : wanted;
    setDraft(start);
    setStep(startStep);
    setRestored(Boolean(saved && hasAnswers(saved.draft)));
    setReady(true);
    // Keep "#send" (a visitor sent straight to the form) and any other foreign hash alone.
    if (!window.location.hash || readStepFromHash()) window.history.replaceState({ pvsQuoteStep: startStep }, "", `#${startStep}`);
  }, [queryService, queryParts, season]);

  // Save every change (this device only).
  React.useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(QUOTE_STORAGE_KEY, serializeSaved(draft, step));
    } catch {
      // Private browsing: the questions still work, they just cannot remember.
    }
  }, [draft, step, ready]);

  // The browser's own Back and Forward move between questions.
  React.useEffect(() => {
    const onPop = () => {
      const target = readStepFromHash();
      if (!target) return;
      moved.current = true;
      setErrors({});
      setDone(false);
      setStep(target);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Put keyboard and screen reader users on the new question.
  React.useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    headingRef.current?.focus();
  }, [step, done]);

  const set = <K extends keyof QuoteDraft>(key: K, value: QuoteDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors({});
  };

  const goTo = (target: QuoteStepId) => {
    moved.current = true;
    setErrors({});
    setDone(false);
    setStep(target);
    window.history.pushState({ pvsQuoteStep: target }, "", `#${target}`);
  };

  const index = stepIndex(step);
  const current = QUOTE_STEPS[index];
  const isLast = index === QUOTE_STEPS.length - 1;
  const summary = composeSummary(draft, season);

  const startOver = () => {
    try {
      window.localStorage.removeItem(QUOTE_STORAGE_KEY);
    } catch {
      // Nothing to clear.
    }
    setDraft(emptyDraft());
    setRestored(false);
    setCopied("");
    goTo("services");
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const found = stepErrors(step, draft);
    if (Object.keys(found).length) {
      setErrors(found);
      return;
    }
    if (!isLast) {
      goTo(QUOTE_STEPS[index + 1].id);
      return;
    }
    if (draft.services.length === 0) {
      goTo("services");
      setErrors(stepErrors("services", draft));
      return;
    }
    moved.current = true;
    setCopied("");
    setDone(true);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied("yes");
    } catch {
      // No clipboard permission: select the text so one more key press copies it.
      summaryRef.current?.focus();
      summaryRef.current?.select();
      setCopied("select");
    }
  };

  const jobs = jobsFor(draft.parts, season);
  const questions = questionsFor(draft.services);
  const stops = QUOTE_STEPS.map((s) => ({ id: s.id, label: s.label }));

  if (done) {
    return (
      <div className="pvs-card p-5 sm:p-6" data-testid="quote-done">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-pvs-grass text-pvs-navy-950">
            <Check aria-hidden className="h-5 w-5" strokeWidth={3} />
          </span>
          <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-pvs-text-strong outline-none">
            Your request is written
          </h2>
        </div>
        <p className="mt-3 text-pvs-text-body">
          <strong className="text-pvs-text-strong">Nothing has been sent yet.</strong> Copy it, paste it into the message box of the request form below, add your name and how to reach you there, and send it from that form.
        </p>
        <label htmlFor="q-summary" className="sr-only">
          Your written request
        </label>
        <textarea id="q-summary" ref={summaryRef} readOnly rows={Math.min(10, summary.split("\n").length + 1)} value={summary} className={cn(input, "mt-4 h-auto py-3")} />
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <Button type="button" variant="primary" size="lg" onClick={copy} data-testid="quote-copy">
            Copy my request
          </Button>
          <Button asChild variant="secondary" size="lg">
            <a href={`#${formId}`} data-testid="quote-to-form">
              Go to the request form
            </a>
          </Button>
          <Button type="button" variant="ghost" onClick={() => goTo("review")} data-testid="quote-change">
            Change my answers
          </Button>
        </div>
        <p role="status" aria-live="polite" className="mt-3 min-h-6 text-sm font-semibold text-pvs-grass">
          {copied === "yes" ? "Copied. Paste it into the form below." : copied === "select" ? "The text is selected. Copy it, then paste it into the form below." : ""}
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_13rem] lg:gap-10" data-testid="quote-flow" data-ready={ready ? "yes" : "no"}>
      <div className="min-w-0">
        {restored ? (
          <p className="mb-4 flex flex-wrap items-center gap-x-3 rounded-xl border border-pvs-navy-700 bg-pvs-navy-900 px-4 py-2 text-sm text-pvs-text-body">
            <span>Welcome back. Your answers were saved on this device.</span>
            <button type="button" onClick={startOver} className="inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4" data-testid="quote-start-over">
              Start over
            </button>
          </p>
        ) : null}
        <form onSubmit={onSubmit} noValidate className="pvs-card p-5 sm:p-6">
          <p className="text-sm font-semibold text-pvs-text-muted">
            Question {index + 1} of {QUOTE_STEPS.length}
          </p>
          <h2 id="quote-question" ref={headingRef} tabIndex={-1} className="mt-1 text-2xl font-bold text-pvs-text-strong outline-none">
            {current.question}
          </h2>

          <div className="mt-5">
            {step === "services" ? (
              <fieldset aria-describedby={errors.services ? "err-services" : undefined}>
                <legend className="sr-only">Services</legend>
                {jobs.length ? (
                  <div className="mb-4 rounded-xl border border-pvs-navy-700 bg-pvs-navy-800 p-4">
                    <p className="font-bold text-pvs-text-strong">From the house you built:</p>
                    <ul className="mt-1 list-disc pl-5 text-pvs-text-body">
                      {jobs.map((job) => (
                        <li key={job}>{job}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {draft.askedFor ? <p className="mb-4 text-pvs-text-body">You asked about {draft.askedFor}. We have noted it.</p> : null}
                <p className="mb-3 text-pvs-text-muted">Tick everything you would like a quote for.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {QUOTE_SERVICES.map((option) => (
                    <label key={option} className={choice}>
                      <input
                        type="checkbox"
                        name="services"
                        value={option}
                        checked={draft.services.includes(option)}
                        onChange={(e) =>
                          set(
                            "services",
                            QUOTE_SERVICES.filter((s) => (s === option ? e.target.checked : draft.services.includes(s)))
                          )
                        }
                        className="h-5 w-5 shrink-0 accent-[#FFC317]"
                      />
                      <span>{option}</span>
                    </label>
                  ))}
                </div>
                {errors.services ? (
                  <p id="err-services" className="mt-2 text-sm font-semibold text-pvs-danger-soft">
                    {errors.services}
                  </p>
                ) : null}
              </fieldset>
            ) : null}

            {step === "property" ? (
              <div className="flex flex-col gap-6">
                <p className="text-pvs-text-muted">These help us quote faster. Skip any you are not sure about.</p>
                {questions.map((q) => (
                  <fieldset key={q.id}>
                    <legend className={labelText}>{q.label}</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {q.options.map((option) => (
                        <label key={option} className={choice}>
                          <input
                            type="radio"
                            name={`property-${q.id}`}
                            value={option}
                            checked={draft.property[q.id] === option}
                            onChange={() => set("property", { ...draft.property, [q.id]: option })}
                            className="h-5 w-5 shrink-0 accent-[#FFC317]"
                          />
                          <span>{option}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
            ) : null}

            {step === "timing" ? (
              <fieldset>
                <legend className="sr-only">Timing</legend>
                <div className="grid gap-2">
                  {TIMING_OPTIONS.map((option) => (
                    <label key={option} className={choice}>
                      <input type="radio" name="timing" value={option} checked={draft.timing === option} onChange={() => set("timing", option)} className="h-5 w-5 shrink-0 accent-[#FFC317]" />
                      <span>{option}</span>
                    </label>
                  ))}
                </div>
                <p className="mt-3 text-sm text-pvs-text-muted">A specific date in mind? Add it on the next question.</p>
              </fieldset>
            ) : null}

            {step === "review" ? (
              <div>
                <label htmlFor="q-note" className={labelText}>
                  Notes for the crew <span className="font-normal text-pvs-text-muted">(optional)</span>
                </label>
                <textarea
                  id="q-note"
                  rows={4}
                  maxLength={2000}
                  className={cn(input, "h-auto py-3")}
                  placeholder="A date you have in mind, a dog in the yard, anything unusual"
                  value={draft.note}
                  onChange={(e) => set("note", e.target.value)}
                />
                <p className="mt-2 text-sm text-pvs-text-muted">Leave out names, numbers and gate codes here. The request form asks for your contact details.</p>
              </div>
            ) : null}
          </div>

          {Object.keys(errors).length ? (
            <p role="alert" className="sr-only">
              {Object.values(errors).join(" ")}
            </p>
          ) : null}

          <div className="mt-6 flex items-center justify-between gap-3">
            {index > 0 ? (
              <Button type="button" variant="ghost" onClick={() => goTo(QUOTE_STEPS[index - 1].id)} data-testid="quote-back">
                Back
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" variant="primary" size="lg" disabled={!ready} data-testid="quote-next" className="min-w-[8.5rem]">
              {isLast ? "Write my request" : "Next"}
            </Button>
          </div>
        </form>
        <p className="mt-3 text-sm text-pvs-text-muted">Your answers stay on this device. Nothing is sent from these questions.</p>
      </div>

      <aside aria-label="Your progress" className="min-w-0">
        <RouteLine stops={stops} current={index} label="Questions before your request" />
      </aside>
    </div>
  );
}
