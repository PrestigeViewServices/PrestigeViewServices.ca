"use client";

import { useRef, useState } from "react";
import { resetTemplateAction, saveTemplateAction } from "@/app/admin/crm/message-actions";
import { MERGE_FIELDS, SAMPLE_FIELDS, smsParts, unknownFields } from "@/lib/crm/message-shared";
import { adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "./action-form";
import { btnGhost, hint, input, label, textarea } from "./styles";

const fill = (t: string) => t.replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (_, k: string) => SAMPLE_FIELDS[k] ?? "").replace(/([ap]\.m\.)\.(?!\.)/g, "$1");

/** Edit the wording of one automatic message, with a live preview using made-up details. */
export function TemplateEditor({
  kind,
  channel,
  division,
  subject: subject0,
  body: body0,
  custom,
  canEdit,
}: {
  kind: string;
  channel: "sms" | "email";
  division: string;
  subject: string;
  body: string;
  /** True when this wording was changed from the original (or is a service type's own). */
  custom: boolean;
  canEdit: boolean;
}) {
  const [subject, setSubject] = useState(subject0);
  const [body, setBody] = useState(body0);
  const box = useRef<HTMLTextAreaElement>(null);
  const uid = `${kind}-${channel}`;
  const bad = unknownFields(`${subject} ${body}`);
  const shown = channel === "sms" ? `Prestige View Services: ${fill(body)}${/\bSTOP\b/.test(body) ? "" : " Reply STOP to opt out."}` : fill(body);

  const insert = (key: string) => {
    const el = box.current;
    const tag = `{{${key}}}`;
    if (!el) return setBody((b) => b + tag);
    const at = el.selectionStart ?? body.length;
    setBody(body.slice(0, at) + tag + body.slice(el.selectionEnd ?? at));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(at + tag.length, at + tag.length); });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
        <ActionForm action={saveTemplateAction}>
          <input type="hidden" name="kind" value={kind} /><input type="hidden" name="channel" value={channel} /><input type="hidden" name="division" value={division} />
          <fieldset disabled={!canEdit} className="disabled:opacity-70">
            {channel === "email" && (
              <div className="mb-2">
                <label className={label} htmlFor={`${uid}-subject`}>Subject</label>
                <input id={`${uid}-subject`} name="subject" className={input} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
              </div>
            )}
            <label className={label} htmlFor={`${uid}-body`}>{channel === "sms" ? "Text message" : "Email"}</label>
            <textarea ref={box} id={`${uid}-body`} name="body" rows={channel === "sms" ? 4 : 9} className={textarea} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} />
            {canEdit && (
              <div className="mt-2">
                <p className="text-[11.5px] text-slate-500">Tap a field to drop it in where the cursor is:</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {MERGE_FIELDS.map((f) => (
                    <button key={f.key} type="button" onClick={() => insert(f.key)} title={f.label} className="rounded-full border border-white/[0.09] px-2 py-1 text-[11.5px] text-slate-300 hover:bg-white/[0.06]">{f.label}</button>
                  ))}
                </div>
              </div>
            )}
            {bad.length > 0 && <p className="mt-2 text-[12px] text-rose-300">Unknown field{bad.length === 1 ? "" : "s"}: {bad.map((b) => `{{${b}}}`).join(", ")}. It would print as a blank.</p>}
            {canEdit && <SubmitButton className={`${adminBtn.primary} mt-3`}>Save wording</SubmitButton>}
          </fieldset>
        </ActionForm>
        {canEdit && custom && (
          <ActionForm action={resetTemplateAction} confirm={division ? "Remove this service type's own wording?" : "Put the original wording back?"} className="mt-1">
            <input type="hidden" name="kind" value={kind} /><input type="hidden" name="channel" value={channel} /><input type="hidden" name="division" value={division} />
            <SubmitButton className={btnGhost}>{division ? "Remove, use the general wording" : "Put the original wording back"}</SubmitButton>
          </ActionForm>
        )}
      </div>
      <div>
        <p className={label}>What the client would see (made-up details)</p>
        <div className="rounded-xl border border-white/[0.09] bg-[#0A0E18] p-3">
          {channel === "email" && <p className="mb-2 border-b border-white/[0.06] pb-2 text-[13px] font-semibold text-slate-100">{fill(subject) || "(no subject)"}</p>}
          <p className="whitespace-pre-wrap break-words text-[13.5px] text-slate-200">{shown}</p>
        </div>
        {channel === "sms" && <p className={hint}>{shown.length} characters, about {smsParts(shown)} text{smsParts(shown) === 1 ? "" : "s"} per client. The business name and the STOP line are always added.</p>}
      </div>
    </div>
  );
}
