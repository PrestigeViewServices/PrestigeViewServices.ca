import { sendConfirmationAction } from "@/app/admin/crm/job-actions";
import { adminBtn } from "@/components/admin/page-header";
import { dayTime } from "@/lib/crm/format";
import type { ConfirmChannel, ConfirmPreview } from "@/lib/crm/reminders";
import { ActionForm, SubmitButton } from "./action-form";
import { hint } from "./styles";

const box = "h-5 w-5 shrink-0 accent-blue-500";
const row = "flex min-h-10 items-center gap-2.5 text-[13.5px]";
const words = "whitespace-pre-wrap break-words rounded-md border border-white/[0.08] bg-[#0A0E18] px-2.5 py-2 text-[13px] leading-relaxed text-slate-100";

/** One way of sending: the tick box, then the exact words and where they go, or the plain reason it cannot go. */
function Way({ name, title, c }: { name: "sms" | "email"; title: string; c: ConfirmChannel }) {
  const ok = c.state === "ok" && c.body != null;
  return (
    <div className="rounded-md border border-white/[0.07] p-2.5">
      <label className={`${row} ${ok ? "text-slate-100" : "text-slate-500"}`}>
        <input type="checkbox" name={name} className={box} defaultChecked={ok && !c.already} disabled={!ok} />
        <span className="font-medium">{title}</span>
        {ok && c.to && <span className="min-w-0 truncate text-[12.5px] text-slate-400">to {c.to}</span>}
      </label>
      {ok ? (
        <div className="mt-1 space-y-1.5">
          {c.subject && (
            <p className="text-[12.5px] text-slate-300">
              <span className="text-slate-500">Subject: </span>
              {c.subject}
            </p>
          )}
          <p className={words}>{c.body}</p>
          {c.already && <p className="text-[12px] text-sky-200">One already went for this day and time, so this is left unticked. To send it once more, tick it and tick Send it again below.</p>}
          {c.notes.map((n) => (
            <p key={n} className="text-[12px] text-amber-200">{n}</p>
          ))}
        </div>
      ) : (
        <p className="mt-0.5 text-[12.5px] text-amber-200">Cannot be sent. {c.why}</p>
      )}
    </div>
  );
}

/**
 * Send the client a booking confirmation for one visit: text, email or both.
 *
 * Nothing goes on its own. The box shows the exact words and where they go,
 * and they are sent only when someone presses the button and answers the
 * "are you sure" question. A way that cannot be used says why in plain words
 * instead of failing after the press.
 */
export function ConfirmBox({ visitId, preview, sentAt, sentVia, showWhen = false }: { visitId: string; preview: ConfirmPreview; sentAt: Date | null; sentVia: string | null; /** say which day is being confirmed (the job page, where it is not otherwise on screen) */ showWhen?: boolean }) {
  const via = sentVia ? sentVia.split("+").map((c) => (c === "sms" ? "text" : "email")).join(" and ") : "";
  const sent = sentAt && <p className="mb-2 rounded-md border border-emerald-400/25 bg-emerald-400/[0.07] px-2.5 py-1.5 text-[12.5px] text-emerald-100">Last confirmation sent {dayTime(sentAt)}{via ? ` by ${via}` : ""}.</p>;
  if (preview.blocked) {
    return (
      <div>
        {sent}
        <p className="text-[13px] text-slate-400">{preview.blocked}</p>
      </div>
    );
  }
  const can = preview.sms.state === "ok" || preview.email.state === "ok";
  const already = preview.sms.already || preview.email.already;
  return (
    <div>
      {showWhen && preview.when && <p className="mb-2 text-[13px] text-slate-300">{preview.when}</p>}
      {sent}
      <p className={`mb-2 rounded-md border px-2.5 py-1.5 text-[12.5px] ${preview.live ? "border-sky-400/25 bg-sky-400/[0.07] text-sky-100" : "border-amber-400/25 bg-amber-400/[0.07] text-amber-100"}`}>
        {preview.live ? "Live: this goes to the client when you press send. Nothing is sent before that." : preview.modeNote}
      </p>
      <ActionForm
        action={sendConfirmationAction}
        confirm={preview.live ? "Send this booking confirmation to the client now?" : "Test mode: the client will not receive anything. Save this confirmation as a test?"}
      >
        <input type="hidden" name="visitId" value={visitId} />
        <input type="hidden" name="stamp" value={preview.stamp} />
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[12px] font-medium text-slate-400">Exactly what goes out. Untick a way to leave it out.</legend>
          <Way name="sms" title="Text" c={preview.sms} />
          <Way name="email" title="Email" c={preview.email} />
          {already && (
            <label className={`${row} text-slate-300`}>
              <input type="checkbox" name="again" className={box} /> Send it again
            </label>
          )}
        </fieldset>
        {can && <SubmitButton className={`${adminBtn.secondary} mt-2`}>{preview.live ? "Send confirmation" : "Send confirmation (test)"}</SubmitButton>}
        <p className={hint}>
          {can
            ? "By text the client can reply C to confirm or R to ask for a new time. To change the wording, go to Messages, then come back here."
            : "Nothing can be sent yet. Fix what is listed above, then come back here."}
        </p>
      </ActionForm>
    </div>
  );
}
