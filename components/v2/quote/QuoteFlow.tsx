"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { Button, RouteLine } from "@/components/ui2";
import { SERVICE_OPTIONS } from "@/lib/crm/quote-shared";
import { jobsFor } from "@/lib/v2/house-parts";
import {
  OTHER_TOWN,
  QUOTE_ENDPOINT,
  QUOTE_STEPS,
  QUOTE_STORAGE_KEY,
  TIMING_OPTIONS,
  TOWN_OPTIONS,
  applyQuery,
  buildPayload,
  cityOf,
  emptyDraft,
  firstStepWithErrors,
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
import { siteConfig } from "@/lib/site";
import { telHref } from "@/lib/v2/brand";
import { cn } from "@/lib/utils";

export type QuoteFlowProps = {
  season: Season;
  /** From the address bar: "?service=gutter-cleaning" and "?parts=windows,gutters". */
  query: { service?: string; parts?: string };
  /**
   * "live": Send posts the request to the site's request address.
   * "practice": the owner's preview while the site still takes requests
   * through the other form. Send posts NOTHING.
   */
  mode: "live" | "practice";
};

const input =
  "block h-14 w-full rounded-xl border border-pvs-navy-600 bg-pvs-navy-900 px-4 text-base text-pvs-text-strong placeholder:text-pvs-text-faint focus-visible:outline-offset-0";
const labelText = "mb-2 block font-semibold text-pvs-text-strong";
const choice =
  "flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-pvs-navy-600 bg-pvs-navy-900 px-4 py-2 text-pvs-text-strong transition-colors duration-pvs-feedback has-[:checked]:border-pvs-sun has-[:checked]:bg-pvs-navy-800 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-pvs-sky";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-2 text-sm font-semibold text-pvs-danger-soft">
      {message}
    </p>
  );
}

function readStepFromHash(): QuoteStepId | null {
  const id = window.location.hash.replace(/^#/, "");
  return QUOTE_STEPS.some((s) => s.id === id) ? (id as QuoteStepId) : null;
}

/**
 * The quote request, one question at a time.
 *
 * - Answers are saved on this device as they are typed, and come back after
 *   a reload, the Back button, or closing the tab. They are cleared once the
 *   request is sent.
 * - Back always works: the on-screen Back, and the browser's own.
 * - Each step is checked with the same rules the server uses before moving on.
 * - Nothing is sent until Send is pressed, and then exactly what the current
 *   request form sends, to the same address.
 */
export function QuoteFlow({ season, query, mode }: QuoteFlowProps) {
  const [draft, setDraft] = React.useState<QuoteDraft>(emptyDraft);
  const [step, setStep] = React.useState<QuoteStepId>("services");
  const [ready, setReady] = React.useState(false);
  const [restored, setRestored] = React.useState(false);
  const [errors, setErrors] = React.useState<StepErrors>({});
  const [state, setState] = React.useState<"idle" | "sending" | "done">("idle");
  const [sendError, setSendError] = React.useState("");
  const headingRef = React.useRef<HTMLHeadingElement>(null);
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
    const base = saved?.draft ?? emptyDraft();
    const start = applyQuery(base, { service: queryService, parts: queryParts }, season);
    const wanted = readStepFromHash() ?? saved?.step ?? "services";
    // Never open on a step ahead of an unanswered one.
    const firstBad = firstStepWithErrors(start, season);
    const startStep = firstBad && stepIndex(wanted) > stepIndex(firstBad) ? firstBad : wanted;
    setDraft(start);
    setStep(startStep);
    setRestored(Boolean(saved && hasAnswers(saved.draft)));
    setReady(true);
    window.history.replaceState({ pvsQuoteStep: startStep }, "", `#${startStep}`);
  }, [queryService, queryParts, season]);

  // Save every change (this device only).
  React.useEffect(() => {
    if (!ready || state === "done") return;
    try {
      window.localStorage.setItem(QUOTE_STORAGE_KEY, serializeSaved(draft, step));
    } catch {
      // Private browsing: the form still works, it just cannot remember.
    }
  }, [draft, step, ready, state]);

  // The browser's own Back and Forward move between questions.
  React.useEffect(() => {
    const onPop = () => {
      const target = readStepFromHash();
      if (!target) return;
      moved.current = true;
      setErrors({});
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
  }, [step, state]);

  const set = <K extends keyof QuoteDraft>(key: K, value: QuoteDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors({});
  };

  const goTo = (target: QuoteStepId, push: boolean) => {
    moved.current = true;
    setErrors({});
    setStep(target);
    if (push) window.history.pushState({ pvsQuoteStep: target }, "", `#${target}`);
    else window.history.replaceState({ pvsQuoteStep: target }, "", `#${target}`);
  };

  const index = stepIndex(step);
  const current = QUOTE_STEPS[index];
  const isLast = index === QUOTE_STEPS.length - 1;

  const back = () => {
    if (index === 0) return;
    goTo(QUOTE_STEPS[index - 1].id, true);
  };

  const startOver = () => {
    try {
      window.localStorage.removeItem(QUOTE_STORAGE_KEY);
    } catch {
      // Nothing to clear.
    }
    setDraft(emptyDraft());
    setRestored(false);
    goTo("services", false);
  };

  const send = async () => {
    const firstBad = firstStepWithErrors(draft, season);
    if (firstBad) {
      setErrors(stepErrors(firstBad, draft, season));
      if (firstBad !== step) goTo(firstBad, true);
      setErrors(stepErrors(firstBad, draft, season));
      return;
    }
    setSendError("");
    setState("sending");
    try {
      if (mode === "live") {
        const res = await fetch(QUOTE_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildPayload(draft, season)),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string; field?: string };
          setState("idle");
          const owner = QUOTE_STEPS.find((s) => data.field && s.fields.includes(data.field));
          const message = data.error || "That did not go through. Please try again, or call us.";
          if (owner && owner.id !== step) goTo(owner.id, true);
          if (owner && data.field) setErrors({ [data.field]: message });
          else setSendError(message);
          return;
        }
      }
      try {
        window.localStorage.removeItem(QUOTE_STORAGE_KEY);
        window.localStorage.removeItem("pvs.house");
      } catch {
        // Nothing to clear.
      }
      moved.current = true;
      setState("done");
      window.history.replaceState({}, "", window.location.pathname);
    } catch {
      setState("idle");
      setSendError("That did not go through. Check your connection and try again, or call us.");
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (state === "sending") return;
    const found = stepErrors(step, draft, season);
    if (Object.keys(found).length) {
      setErrors(found);
      return;
    }
    if (isLast) void send();
    else goTo(QUOTE_STEPS[index + 1].id, true);
  };

  if (state === "done") {
    return (
      <div className="pvs-card p-6" data-testid="quote-done">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-pvs-grass text-pvs-navy-950">
            <Check aria-hidden className="h-5 w-5" strokeWidth={3} />
          </span>
          <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-pvs-text-strong outline-none">
            {mode === "live" ? "Request received" : "Practice run finished"}
          </h2>
        </div>
        <p className="mt-3 text-pvs-text-body" role="status">
          {mode === "live"
            ? `Thanks${draft.firstName.trim() ? `, ${draft.firstName.trim()}` : ""}. We will be in touch within one business day with your quote.`
            : "Nothing was sent. This guided form is a preview: real requests still go through the form below."}
        </p>
      </div>
    );
  }

  const jobs = jobsFor(draft.parts, season);
  const questions = questionsFor(draft.services);
  const stops = QUOTE_STEPS.map((s) => ({ id: s.id, label: s.label }));

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-12" data-testid="quote-flow" data-ready={ready ? "yes" : "no"} data-mode={mode}>
      <div className="min-w-0">
        {restored ? (
          <p className="mb-4 flex flex-wrap items-center gap-x-3 rounded-xl border border-pvs-navy-700 bg-pvs-navy-900 px-4 py-2 text-sm text-pvs-text-body">
            <span>Welcome back. Your answers were saved on this device.</span>
            <button type="button" onClick={startOver} className="inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4">
              Start over
            </button>
          </p>
        ) : null}

        <form onSubmit={onSubmit} noValidate className="pvs-card p-5 sm:p-6" aria-labelledby="quote-question">
          <p className="text-sm font-semibold text-pvs-text-muted">
            Step {index + 1} of {QUOTE_STEPS.length}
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
                    <p className="font-semibold text-pvs-text-strong">From the house you built:</p>
                    <ul className="mt-1 list-inside list-disc text-pvs-text-body">
                      {jobs.map((job) => (
                        <li key={job}>{job}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {draft.askedFor ? <p className="mb-4 text-pvs-text-body">You asked about {draft.askedFor}. We have noted it.</p> : null}
                <p className="mb-3 text-pvs-text-muted">Tick everything you would like a quote for.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {SERVICE_OPTIONS.map((option) => (
                    <label key={option} className={choice}>
                      <input
                        type="checkbox"
                        name="services"
                        value={option}
                        checked={draft.services.includes(option)}
                        onChange={(e) =>
                          set(
                            "services",
                            SERVICE_OPTIONS.filter((s) => (s === option ? e.target.checked : draft.services.includes(s)))
                          )
                        }
                        className="h-5 w-5 shrink-0 accent-[#FFC317]"
                      />
                      <span>{option}</span>
                    </label>
                  ))}
                </div>
                <FieldError id="err-services" message={errors.services} />
              </fieldset>
            ) : null}

            {step === "address" ? (
              <div className="flex flex-col gap-4">
                <div>
                  <label htmlFor="q-street" className={labelText}>
                    Street address
                  </label>
                  <input
                    id="q-street"
                    className={input}
                    autoComplete="street-address"
                    maxLength={200}
                    value={draft.streetAddress}
                    onChange={(e) => set("streetAddress", e.target.value)}
                    aria-invalid={errors.streetAddress ? true : undefined}
                    aria-describedby={errors.streetAddress ? "err-street" : "hint-street"}
                  />
                  <p id="hint-street" className="mt-2 text-sm text-pvs-text-muted">
                    It lets us look at the property before we call. Leave it blank if you would rather tell us later.
                  </p>
                  <FieldError id="err-street" message={errors.streetAddress} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="q-town" className={labelText}>
                      Town
                    </label>
                    <select id="q-town" className={input} value={draft.town} onChange={(e) => set("town", e.target.value)}>
                      <option value="">Choose a town</option>
                      {TOWN_OPTIONS.map((town) => (
                        <option key={town} value={town}>
                          {town}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="q-postal" className={labelText}>
                      Postal code
                    </label>
                    <input
                      id="q-postal"
                      className={input}
                      autoComplete="postal-code"
                      autoCapitalize="characters"
                      maxLength={20}
                      value={draft.postalCode}
                      onChange={(e) => set("postalCode", e.target.value)}
                      aria-invalid={errors.postalCode ? true : undefined}
                      aria-describedby={errors.postalCode ? "err-postal" : undefined}
                    />
                    <FieldError id="err-postal" message={errors.postalCode} />
                  </div>
                </div>
                {draft.town === OTHER_TOWN ? (
                  <div>
                    <label htmlFor="q-town-other" className={labelText}>
                      Which town?
                    </label>
                    <input
                      id="q-town-other"
                      className={input}
                      autoComplete="address-level2"
                      maxLength={80}
                      value={draft.townOther}
                      onChange={(e) => set("townOther", e.target.value)}
                      aria-invalid={errors.city ? true : undefined}
                      aria-describedby={errors.city ? "err-city" : undefined}
                    />
                    <FieldError id="err-city" message={errors.city} />
                  </div>
                ) : null}
              </div>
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
                      <input
                        type="radio"
                        name="timing"
                        value={option}
                        checked={draft.timing === option}
                        onChange={() => set("timing", option)}
                        className="h-5 w-5 shrink-0 accent-[#FFC317]"
                      />
                      <span>{option}</span>
                    </label>
                  ))}
                </div>
                <p className="mt-3 text-sm text-pvs-text-muted">A specific date in mind? Add it on the last step.</p>
              </fieldset>
            ) : null}

            {step === "name" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="q-first" className={labelText}>
                    First name
                  </label>
                  <input
                    id="q-first"
                    className={input}
                    autoComplete="given-name"
                    maxLength={60}
                    required
                    value={draft.firstName}
                    onChange={(e) => set("firstName", e.target.value)}
                    aria-invalid={errors.firstName ? true : undefined}
                    aria-describedby={errors.firstName ? "err-first" : undefined}
                  />
                  <FieldError id="err-first" message={errors.firstName} />
                </div>
                <div>
                  <label htmlFor="q-last" className={labelText}>
                    Last name
                  </label>
                  <input
                    id="q-last"
                    className={input}
                    autoComplete="family-name"
                    maxLength={60}
                    value={draft.lastName}
                    onChange={(e) => set("lastName", e.target.value)}
                    aria-invalid={errors.lastName ? true : undefined}
                    aria-describedby={errors.lastName ? "err-last" : undefined}
                  />
                  <FieldError id="err-last" message={errors.lastName} />
                </div>
              </div>
            ) : null}

            {step === "contact" ? (
              <div className="flex flex-col gap-4">
                <p className="text-pvs-text-muted">A phone number or an email is enough. Both is best.</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="q-phone" className={labelText}>
                      Phone
                    </label>
                    <input
                      id="q-phone"
                      type="tel"
                      inputMode="tel"
                      className={input}
                      autoComplete="tel"
                      maxLength={40}
                      value={draft.phone}
                      onChange={(e) => set("phone", e.target.value)}
                      aria-invalid={errors.phone ? true : undefined}
                      aria-describedby={errors.phone ? "err-phone" : undefined}
                    />
                    <FieldError id="err-phone" message={errors.phone} />
                  </div>
                  <div>
                    <label htmlFor="q-email" className={labelText}>
                      Email
                    </label>
                    <input
                      id="q-email"
                      type="email"
                      inputMode="email"
                      className={input}
                      autoComplete="email"
                      maxLength={200}
                      value={draft.email}
                      onChange={(e) => set("email", e.target.value)}
                      aria-invalid={errors.email ? true : undefined}
                      aria-describedby={errors.email ? "err-email" : undefined}
                    />
                    <FieldError id="err-email" message={errors.email} />
                  </div>
                </div>
                <label className="flex min-h-12 cursor-pointer items-start gap-3 text-sm text-pvs-text-body">
                  <input type="checkbox" checked={draft.smsOk} onChange={(e) => set("smsOk", e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#FFC317]" />
                  <span>Text me about my quote and appointments. Message rates may apply. Reply STOP any time to opt out.</span>
                </label>
              </div>
            ) : null}

            {step === "review" ? (
              <div className="flex flex-col gap-4">
                <div>
                  <label htmlFor="q-note" className={labelText}>
                    Notes for the crew <span className="font-normal text-pvs-text-muted">(optional)</span>
                  </label>
                  <textarea
                    id="q-note"
                    rows={4}
                    maxLength={2000}
                    className={cn(input, "h-auto py-3")}
                    placeholder="Gate code, a date you have in mind, a dog in the yard"
                    value={draft.note}
                    onChange={(e) => set("note", e.target.value)}
                    aria-invalid={errors.details ? true : undefined}
                    aria-describedby={errors.details ? "err-details" : undefined}
                  />
                  <FieldError id="err-details" message={errors.details} />
                </div>
                {/* Spam trap, hidden the same way as on the current form. A person never sees or fills it. */}
                <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                  <label>
                    Website
                    <input tabIndex={-1} autoComplete="off" name="website" value={draft.website} onChange={(e) => set("website", e.target.value)} />
                  </label>
                </div>
                <div className="rounded-xl border border-pvs-navy-700 bg-pvs-navy-800 p-4">
                  <h3 className="font-bold text-pvs-text-strong">What we will send</h3>
                  <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
                    <dt className="text-pvs-text-muted">Quote for</dt>
                    <dd className="text-pvs-text-body">{draft.services.join(", ") || "Not chosen"}</dd>
                    <dt className="text-pvs-text-muted">Property</dt>
                    <dd className="break-words text-pvs-text-body">{[draft.streetAddress.trim(), cityOf(draft), draft.postalCode.trim()].filter(Boolean).join(", ") || "Not given"}</dd>
                    <dt className="text-pvs-text-muted">Name</dt>
                    <dd className="break-words text-pvs-text-body">{`${draft.firstName} ${draft.lastName}`.trim() || "Not given"}</dd>
                    <dt className="text-pvs-text-muted">Reach you at</dt>
                    <dd className="break-words text-pvs-text-body">{[draft.phone.trim(), draft.email.trim()].filter(Boolean).join(", ") || "Not given"}</dd>
                    {draft.timing ? (
                      <>
                        <dt className="text-pvs-text-muted">Timing</dt>
                        <dd className="text-pvs-text-body">{draft.timing}</dd>
                      </>
                    ) : null}
                  </dl>
                </div>
                {mode === "practice" ? <p className="text-sm font-semibold text-pvs-sun">Preview: pressing Send here sends nothing.</p> : null}
              </div>
            ) : null}
          </div>

          {sendError ? (
            <p role="alert" className="mt-4 rounded-xl border border-pvs-danger bg-pvs-navy-900 px-4 py-3 font-semibold text-pvs-danger-soft">
              {sendError}{" "}
              <a href={telHref()} className="underline underline-offset-4">
                {siteConfig.phoneDisplay}
              </a>
            </p>
          ) : null}
          {Object.keys(errors).length ? (
            <p role="alert" className="sr-only">
              {Object.values(errors).join(" ")}
            </p>
          ) : null}

          <div className="mt-6 flex items-center justify-between gap-3">
            {index > 0 ? (
              <Button type="button" variant="ghost" onClick={back} data-testid="quote-back">
                Back
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" variant="primary" size="lg" disabled={state === "sending" || !ready} data-testid="quote-next" className="min-w-[8.5rem]">
              {isLast ? (state === "sending" ? "Sending" : "Send my request") : "Next"}
            </Button>
          </div>
        </form>
        <p className="mt-3 text-sm text-pvs-text-muted">
          Your answers stay on this device until you press Send. No obligation.
        </p>
      </div>

      <aside aria-label="Your progress" className="min-w-0">
        <RouteLine stops={stops} current={index} label="Steps in your quote request" />
      </aside>
    </div>
  );
}
