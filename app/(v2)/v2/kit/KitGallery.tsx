"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import {
  AnimatedList,
  Button,
  Card,
  ExpandCard,
  HoldToDelete,
  ProgressBar,
  RouteLine,
  Row,
  Sheet,
  Spotlight,
  Stack,
  Tabs,
  Toggle,
  TransitionLink,
  UndoToast,
  startViewTransition,
  useUndo,
} from "@/components/ui2";
import { RevealKitDemo } from "@/components/photos";

/** Sample content only: nothing here is a real price, job or customer. */
const STOPS = [
  { id: "a", label: "First stop", detail: "Sample" },
  { id: "b", label: "Second stop", detail: "Sample" },
  { id: "c", label: "Third stop", detail: "Sample" },
  { id: "d", label: "Last stop", detail: "Sample" },
];

type SampleRow = { id: string; name: string; order: number };
const ROWS: SampleRow[] = [
  { id: "1", name: "Sample row C", order: 3 },
  { id: "2", name: "Sample row A", order: 1 },
  { id: "3", name: "Sample row B", order: 2 },
];

function Piece({ name, note, children }: { name: string; note: string; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h2 id={id} className="text-xl font-bold text-pvs-text-strong">
        {name}
      </h2>
      <p className="mb-4 mt-1 text-sm text-pvs-text-muted">{note}</p>
      {children}
    </section>
  );
}

export function KitGallery() {
  const [tab, setTab] = React.useState("one");
  const [on, setOn] = React.useState(true);
  const [sheet, setSheet] = React.useState(false);
  const [progress, setProgress] = React.useState(3);
  const [stop, setStop] = React.useState(1);
  const [rows, setRows] = React.useState(ROWS);
  const [sorted, setSorted] = React.useState(false);
  const [deleted, setDeleted] = React.useState(0);
  const [boxColour, setBoxColour] = React.useState<"sun" | "sky">("sun");
  const undo = useUndo();

  const removeRow = (row: SampleRow) => {
    const before = rows;
    undo.run({
      label: `${row.name} removed`,
      apply: () => setRows((r) => r.filter((x) => x.id !== row.id)),
      commit: () => undefined, // a real page saves here
      revert: () => setRows(before),
    });
  };

  return (
    <div className="mt-10 grid gap-12 lg:grid-cols-2">
      <Piece name="Button" note="Press feedback. 48 px tall, 56 px for the large size.">
        <Row>
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button size="lg">Large</Button>
          <Button disabled>Disabled</Button>
        </Row>
      </Piece>

      <Piece name="Tabs" note="The marker slides to the chosen tab. Arrow keys move between tabs.">
        <Tabs
          label="Sample tabs"
          value={tab}
          onValueChange={setTab}
          items={[
            { id: "one", label: "First", content: <Card>First panel</Card> },
            { id: "two", label: "Second", content: <Card>Second panel</Card> },
            { id: "three", label: "Third", content: <Card>Third panel</Card> },
          ]}
        />
      </Piece>

      <Piece name="ExpandCard" note="Opens to show more. Enter or Space on the heading.">
        <Stack gap={3}>
          <ExpandCard title="Closed to start" summary="A short line under the title">
            The extra detail sits here.
          </ExpandCard>
          <ExpandCard title="Open to start" defaultOpen>
            This one starts open.
          </ExpandCard>
        </Stack>
      </Piece>

      <Piece name="Spotlight" note="A soft light follows the mouse. Nothing happens on a touch screen.">
        <Spotlight className="rounded-3xl">
          <Card>
            <p className="font-semibold text-pvs-text-strong">Move the mouse over this card</p>
            <p className="mt-1 text-pvs-text-muted">Mouse only.</p>
          </Card>
        </Spotlight>
      </Piece>

      <Piece name="AnimatedList and Undo" note="Rows slide when sorted. Remove one: it can be taken back for 6 seconds.">
        <Stack gap={3}>
          <Row>
            <Button
              variant="secondary"
              onClick={() => {
                setSorted((s) => !s);
                setRows((r) => [...r].sort((a, b) => (sorted ? b.order - a.order : a.order - b.order)));
              }}
            >
              {sorted ? "Sort Z to A" : "Sort A to Z"}
            </Button>
            <Button variant="ghost" onClick={() => setRows(ROWS)}>
              Reset
            </Button>
          </Row>
          <AnimatedList
            items={rows}
            getKey={(r) => r.id}
            renderItem={(r) => (
              <Card padding={0} className="flex items-center justify-between gap-3 py-1 pl-4 pr-1">
                <span className="min-w-0 text-pvs-text-strong">{r.name}</span>
                <Button variant="ghost" onClick={() => removeRow(r)}>
                  Remove
                </Button>
              </Card>
            )}
          />
        </Stack>
      </Piece>

      <Piece name="Toggle" note="A switch. The knob squashes while pressed.">
        <Stack gap={2}>
          <Toggle checked={on} onCheckedChange={setOn} label="Sample setting" />
          <p className="text-sm text-pvs-text-muted" aria-live="polite">
            It is {on ? "on" : "off"}.
          </p>
        </Stack>
      </Piece>

      <Piece name="HoldToDelete" note="Press and hold for 0.9 seconds. A keyboard gets a confirm box instead.">
        <Stack gap={2} align="start">
          <HoldToDelete onDelete={() => setDeleted((n) => n + 1)} confirmTitle="Delete the sample?" />
          <p className="text-sm text-pvs-text-muted" aria-live="polite">
            Deleted {deleted} {deleted === 1 ? "time" : "times"}.
          </p>
        </Stack>
      </Piece>

      <Piece name="ProgressBar" note="Shows a real number, never a guess.">
        <Stack gap={3}>
          <ProgressBar label="Sample progress" value={progress} max={8} valueText={`${progress} of 8`} />
          <Row>
            <Button variant="secondary" onClick={() => setProgress((p) => Math.max(0, p - 1))}>
              One less
            </Button>
            <Button variant="secondary" onClick={() => setProgress((p) => Math.min(8, p + 1))}>
              One more
            </Button>
          </Row>
        </Stack>
      </Piece>

      <Piece name="Sheet" note="Rises from the bottom. Drag the handle down, or press Escape, to close.">
        <Button variant="secondary" onClick={() => setSheet(true)}>
          Open the sheet
        </Button>
        <Sheet open={sheet} onOpenChange={setSheet} title="Sample sheet" description="Drag the handle down to close.">
          <Stack gap={3}>
            <p>Anything can go in here.</p>
            <Button onClick={() => setSheet(false)}>Done</Button>
          </Stack>
        </Sheet>
      </Piece>

      <Piece name="RouteLine" note="Stops joined by a line that fills as they are done.">
        <Stack gap={3}>
          <RouteLine label="Sample route" stops={STOPS} current={stop} />
          <Row>
            <Button variant="secondary" onClick={() => setStop((s) => Math.max(0, s - 1))}>
              Back
            </Button>
            <Button variant="secondary" onClick={() => setStop((s) => Math.min(STOPS.length, s + 1))}>
              Next stop
            </Button>
          </Row>
        </Stack>
      </Piece>

      <Piece name="View transition" note="A cross-fade between two states where the browser can; a plain change where it cannot.">
        <Stack gap={3} align="start">
          <div
            className={boxColour === "sun" ? "h-12 w-full rounded-2xl bg-pvs-sun" : "h-12 w-full rounded-2xl bg-pvs-sky"}
          />
          <Row>
            <Button
              variant="secondary"
              onClick={() =>
                // flushSync: the page must have changed by the time the callback returns.
                void startViewTransition(() => flushSync(() => setBoxColour((c) => (c === "sun" ? "sky" : "sun"))))
              }
            >
              Change colour
            </Button>
            <TransitionLink
              href="/"
              className="inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4"
            >
              Go home with a transition
            </TransitionLink>
          </Row>
        </Stack>
      </Piece>

      <Piece name="Stack, Row, Section, Card" note="Layout. A card inside a card loses its surface, so cards are never nested.">
        <Card>
          <Stack gap={3}>
            <p className="text-pvs-text-strong">A card: solid navy with a thin border.</p>
            <Card>
              <p className="text-pvs-text-muted">A card placed inside it shows as plain content.</p>
            </Card>
          </Stack>
        </Card>
      </Piece>

      <Piece name="Photo reveals" note="A real before photo wiped to a real after photo. Shown here on placeholder panels.">
        <RevealKitDemo />
      </Piece>

      <UndoToast undo={undo} />
    </div>
  );
}
