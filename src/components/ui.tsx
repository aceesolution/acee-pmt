// Not a client file: a server page cannot add to a class name that comes from one.
import { useId } from "react";
import { OfflineNotice } from "./offline-notice";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
const controlBase = `inline-flex items-center justify-center gap-2 rounded-lg font-semibold disabled:cursor-default disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60 ${focusRing}`;

export const buttonClass = `${controlBase} min-h-11 bg-ink px-4 py-2 text-base text-card not-aria-disabled:enabled:hover:bg-ink-hover not-aria-disabled:enabled:active:translate-y-px`;
export const secondaryButtonClass = `${controlBase} min-h-9 border border-line-strong bg-card px-3 py-1.5 text-sm pointer-coarse:min-h-11 not-aria-disabled:enabled:hover:bg-board not-aria-disabled:enabled:active:translate-y-px`;
export const linkClass = `rounded-sm font-semibold underline decoration-line-strong underline-offset-4 hover:decoration-ink active:text-muted ${focusRing}`;
export const panelClass = "rounded-xl border border-line bg-card";
// 16px text, so that iOS does not zoom in on focus.
const inputClass = `min-h-11 w-full rounded-lg border border-line-strong bg-card px-3 py-2 text-base aria-invalid:border-danger ${focusRing}`;

/** Three columns of cards, the middle one in the accent colour. */
export function Wordmark() {
  return (
    <span className="flex items-center gap-2 font-display text-base font-bold tracking-tight">
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
        <rect x="1" y="2" width="5" height="12" rx="1.5" className="fill-ink" />
        <rect x="7.5" y="2" width="5" height="16" rx="1.5" className="fill-accent" />
        <rect x="14" y="2" width="5" height="9" rx="1.5" className="fill-ink" />
      </svg>
      Team Board
    </span>
  );
}

// Card heights in rem, one list per column. Decoration only, so there is no text in them.
const BACKDROP = [
  [7, 4, 9, 5],
  [4, 8, 5],
  [9, 5, 4, 7, 4],
  [5, 5, 8],
  [8, 4, 6, 5],
  [4, 9, 4],
  [6, 6, 5, 8],
];

/** A board seen from close up, running off every edge of the screen. */
function Backdrop() {
  return (
    <div aria-hidden="true" className="absolute inset-0 -z-10 hidden justify-center gap-4 overflow-clip md:flex">
      {BACKDROP.map((cards, column) => (
        <div
          key={column}
          className={`flex w-56 shrink-0 flex-col gap-3 rounded-2xl bg-column p-3 ${column % 2 ? "mbs-16" : "mbs-6"} mbe-[-2rem]`}
        >
          <div className="mbe-1 h-2.5 w-20 rounded-full bg-line" />
          {cards.map((height, card) => (
            <div key={card} style={{ blockSize: `${height}rem` }} className="shrink-0 rounded-xl bg-card/65 p-3">
              <div className="h-2 w-3/4 rounded-full bg-column" />
              <div className="mbs-2 h-2 w-1/2 rounded-full bg-column" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <OfflineNotice />
      {/* Placed from the top, not centred, so an error message does not move what is above it. */}
      <main className="relative isolate flex min-h-dvh items-start justify-center px-4 pbs-[clamp(1.5rem,11dvh,7rem)] pbe-8">
        <Backdrop />
        <div className="w-full max-w-sm space-y-6 rounded-2xl border border-line border-bs-4 border-bs-accent bg-card p-6 shadow-xl shadow-ink/10 motion-safe:animate-rise sm:p-8">
          <div className="space-y-4">
            <Wordmark />
            <h1 className="text-2xl/tight font-bold tracking-tight wrap-break-word">{title}</h1>
          </div>
          {children}
        </div>
      </main>
    </>
  );
}

type FieldProps = { label: string; hint?: string; error?: string };

export function Field({ label, hint, error, ...props }: FieldProps & React.ComponentProps<"input">) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        className={inputClass}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...props}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function SelectField({
  label,
  children,
  ...props
}: { label: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <select id={id} className={inputClass} {...props}>
        {children}
      </select>
    </div>
  );
}

export function PageHeading({ children }: { children: React.ReactNode }) {
  return <h1 className="text-2xl/tight font-bold tracking-tight wrap-anywhere">{children}</h1>;
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium wrap-anywhere text-danger">
      {children}
    </p>
  );
}

/** The full-width button of a form. Disabled while pending, so a form cannot be sent twice. */
export function SubmitButton({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={`${buttonClass} w-full`}>
      {pending && (
        <span
          aria-hidden="true"
          className="size-4 rounded-full border-2 border-current border-bs-transparent motion-safe:animate-spin"
        />
      )}
      {children}
    </button>
  );
}
