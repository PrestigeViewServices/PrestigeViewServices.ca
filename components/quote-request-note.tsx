import type { QuoteRequest } from "@/lib/content/quote-request";

/** Above the request form: the service the visitor came for, and where it goes. */
export function QuoteRequestNote({ request }: { request: QuoteRequest }) {
  const { service, area, box } = request;
  return (
    <div className="mx-auto w-full max-w-[750px] rounded-2xl border border-primary/25 bg-primary/5 p-5">
      <h2 className="text-lg font-semibold">
        Your quote: {service}
        {area ? ` in ${area}` : ""}
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
        {box ? (
          <>
            In the form below, tick <strong className="text-foreground">{box}</strong>.
            {box !== service && (
              <>
                {" "}Then write <strong className="text-foreground">{service}</strong> under
                &ldquo;Anything else we should know?&rdquo;
              </>
            )}
          </>
        ) : (
          <>
            The form below has no box for this yet, and it needs one ticked to send. Tick any box,
            then write <strong className="text-foreground">{service}</strong> under &ldquo;Anything else
            we should know?&rdquo; We quote what you write.
          </>
        )}
      </p>
    </div>
  );
}
