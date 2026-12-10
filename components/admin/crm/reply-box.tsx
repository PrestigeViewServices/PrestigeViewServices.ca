"use client";

import { useState } from "react";
import { Mail, MessageSquare, StickyNote } from "lucide-react";
import { cn } from "@/lib/utils";
import { replyAction } from "@/app/admin/crm/message-actions";
import { smsParts } from "@/lib/crm/message-shared";
import { ActionForm, SubmitButton } from "./action-form";
import { hint, input, label, textarea } from "./styles";
import { adminBtn } from "@/components/admin/page-header";

type Channel = "sms" | "email" | "note";

/**
 * The reply box at the bottom of a conversation: text, email or internal
 * note, with saved replies. `blocked` explains why a channel cannot be used
 * (no number, replied STOP, not linked to a client) instead of hiding it.
 */
export function ReplyBox({
  threadId,
  firstName,
  blocked,
  saved,
  start,
}: {
  threadId: string;
  firstName: string;
  blocked: { sms: string | null; email: string | null };
  saved: { id: string; title: string; body: string }[];
  start: Channel;
}) {
  const [channel, setChannel] = useState<Channel>(start);
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [sentKey, setSentKey] = useState(0);
  const why = channel === "note" ? null : blocked[channel];
  const tabs: { key: Channel; text: string; icon: React.ReactNode }[] = [
    { key: "sms", text: "Text", icon: <MessageSquare className="h-3.5 w-3.5" /> },
    { key: "email", text: "Email", icon: <Mail className="h-3.5 w-3.5" /> },
    { key: "note", text: "Internal note", icon: <StickyNote className="h-3.5 w-3.5" /> },
  ];
  const full = channel === "sms" ? `Prestige View Services: ${body} Reply STOP to opt out.` : body;

  return (
    <div className="rounded-xl border border-white/[0.09] bg-[#0E1322] p-3">
      <div role="tablist" aria-label="How to reply" className="mb-3 flex gap-1.5">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={channel === t.key} onClick={() => setChannel(t.key)} className={cn("inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium", channel === t.key ? (t.key === "note" ? "border-amber-400/50 bg-amber-400/15 text-amber-100" : "border-primary/50 bg-primary/15 text-white") : "border-white/[0.09] text-slate-300 hover:bg-white/[0.06]")}>
            {t.icon} {t.text}
          </button>
        ))}
      </div>

      {why ? (
        <p className="rounded-md border border-amber-400/20 bg-amber-400/[0.06] p-3 text-[12.5px] text-amber-100">{why}</p>
      ) : (
        <ActionForm
          key={sentKey}
          action={async (prev, fd) => {
            const r = await replyAction(prev, fd);
            if (r?.ok) { setBody(""); setSubject(""); }
            return r;
          }}
        >
          <input type="hidden" name="threadId" value={threadId} />
          <input type="hidden" name="channel" value={channel} />
          {saved.length > 0 && channel !== "note" && (
            <div className="mb-2">
              <label className={label} htmlFor="reply-saved">Saved replies</label>
              <select
                id="reply-saved"
                className={input}
                value=""
                onChange={(e) => {
                  const pick = saved.find((x) => x.id === e.target.value);
                  if (pick) setBody(pick.body.replace(/\{\{\s*name\s*\}\}/g, firstName));
                }}
              >
                <option value="">Choose one to fill the box…</option>
                {saved.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
            </div>
          )}
          {channel === "email" && (
            <div className="mb-2">
              <label className={label} htmlFor="reply-subject">Subject</label>
              <input id="reply-subject" name="subject" className={input} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="A message from Prestige View Services" />
            </div>
          )}
          <label className={label} htmlFor="reply-body">{channel === "note" ? "Note (staff only, the client never sees it)" : channel === "sms" ? "Text message" : "Email"}</label>
          <textarea id="reply-body" name="body" rows={channel === "email" ? 6 : 3} className={cn(textarea, channel === "note" && "border-amber-400/25")} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} required />
          {channel === "sms" && (
            <p className={hint}>
              Sent as: &ldquo;Prestige View Services: … Reply STOP to opt out.&rdquo; {body ? `${full.length} characters, ${smsParts(full)} text${smsParts(full) === 1 ? "" : "s"}.` : ""} No texts go out between 8 p.m. and 8 a.m.; one written then waits for morning.
            </p>
          )}
          <div className="mt-3 flex items-center gap-3">
            <SubmitButton className={cn(adminBtn.primary, "h-10")}>{channel === "note" ? "Add note" : channel === "sms" ? "Send text" : "Send email"}</SubmitButton>
            <button type="button" className="text-[12px] text-slate-500 hover:text-slate-300" onClick={() => { setBody(""); setSubject(""); setSentKey((k) => k + 1); }}>Clear</button>
          </div>
        </ActionForm>
      )}
    </div>
  );
}
