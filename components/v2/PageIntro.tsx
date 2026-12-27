import type { ReactNode } from "react";
import Link from "next/link";

/** The top of an inside page: one h1 and one line under it. */
export function PageIntro({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pt-10 sm:px-6 sm:pt-14 lg:px-8">
      <h1 className="text-[2rem] font-extrabold leading-tight tracking-tight text-pvs-text-strong sm:text-5xl">{title}</h1>
      {children ? <p className="mt-3 max-w-2xl text-lg text-pvs-text-body">{children}</p> : null}
    </div>
  );
}

const linkClass = "inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft";

/** The closing line on inside pages. The header carries the yellow quote button; this is the same step in plain links. */
export function ClosingCall() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-16 sm:px-6 lg:px-8">
      <div className="border-t border-pvs-navy-700 pt-8">
        <h2 className="text-2xl font-bold text-pvs-text-strong">Tell us what you need</h2>
        <p className="mt-2 max-w-2xl text-pvs-text-body">Tell us what you need and we will quote it within one business day.</p>
        <p className="mt-2 flex flex-wrap gap-x-6">
          <Link href="/quote" className={linkClass}>
            Get a free quote
          </Link>
          <Link href="/#build" className={linkClass}>
            Build your request on the house
          </Link>
        </p>
      </div>
    </div>
  );
}
