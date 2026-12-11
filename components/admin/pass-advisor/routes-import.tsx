import { Download } from "lucide-react";
import { importRoutesAction } from "@/app/admin/pass-advisor/routes/actions";
import { hint as hintCls, textarea } from "@/components/admin/crm/styles";
import { SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { ROUTES_CSV_HEADER } from "@/lib/pass-advisor/routes-csv";
import { ROUTES_CSV_EXAMPLE_ROW } from "@/lib/pass-advisor/settings-form";
import { cn } from "@/lib/utils";
import { btnQuiet, btnSave, fieldLabel } from "./settings-field";
import { ScoutForm, ScoutSubmit } from "./settings-form";

/**
 * The spreadsheet side of the route table: download it, edit it in Excel or
 * Google Sheets, and bring it back. The example row is made up.
 */

export function RoutesImport({ routeCount }: { routeCount: number }) {
  return (
    <div className="space-y-5">
      <div>
        <a href={`${SCOUT_PATH}/routes/export`} className={btnQuiet}>
          <Download className="h-4 w-4" />
          Download CSV
        </a>
        <p className={cn(hintCls, "leading-snug")}>
          The {routeCount === 1 ? "one route" : `${routeCount} routes`} above, normal and breakdown, as a file a spreadsheet opens. The easiest way to fill in many routes: download, edit, import it back with the replace box ticked.
        </p>
      </div>

      <div>
        <p className={fieldLabel}>The first row must be these column names</p>
        <pre className="mt-1 overflow-x-auto rounded-md border border-white/[0.09] bg-[#0A0E18] p-3 text-[12px] leading-relaxed text-slate-300">
          {ROUTES_CSV_HEADER}
          {"\n"}
          {ROUTES_CSV_EXAMPLE_ROW}
        </pre>
        <p className={cn(hintCls, "leading-snug")}>
          The second line is a made-up example. Unit, Town and Route set are needed on every row. Leave stops blank for 0, and leave minutes blank when you do not have them yet. Breakdown is yes or no. Walkway routes are not in the file.
        </p>
      </div>

      <ScoutForm
        action={importRoutesAction}
        stamp="import"
        footer={
          <div className="mt-4">
            <ScoutSubmit
              className={btnSave}
              confirmWhen="replace"
              confirm="Replace the whole route table with this file? Every route here now, normal and breakdown, is removed first. Walkway routes are not touched."
            >
              Import routes
            </ScoutSubmit>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="routes-csv" className={cn(fieldLabel, "mb-1 block")}>
              Paste the table here
            </label>
            <textarea
              id="routes-csv"
              name="csv"
              rows={6}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={ROUTES_CSV_HEADER}
              className={cn(textarea, "font-mono text-[12.5px]")}
            />
          </div>
          <div>
            <label htmlFor="routes-file" className={cn(fieldLabel, "mb-1 block")}>
              Or choose a CSV file
            </label>
            <input
              id="routes-file"
              name="file"
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="block min-h-11 w-full text-[13px] text-slate-300 file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-white/[0.08] file:px-4 file:text-[13px] file:font-medium file:text-slate-100"
            />
          </div>
          <label
            htmlFor="routes-replace"
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-white/[0.09] bg-[#0A0E18] px-3 py-2.5 text-[13.5px] leading-snug text-slate-100"
          >
            <input id="routes-replace" type="checkbox" name="replace" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" />
            <span className="min-w-0">
              Replace all routes with this file.
              <span className="mt-0.5 block text-[12px] text-slate-400">Left unticked, the routes in the file are added to the ones already here, and nothing is removed.</span>
            </span>
          </label>
          <p className={cn(hintCls, "leading-snug")}>
            If any row in the file has a mistake, nothing is imported and each mistake is listed with its line number.
          </p>
        </div>
      </ScoutForm>
    </div>
  );
}
