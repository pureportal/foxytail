export function Spinner({ label, large = false }: { label?: string; large?: boolean }) {
  return (
    <span
      className={`spinner${large ? " spinner-large" : ""}`}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <img src="/brand/foxytail.svg" alt="" width="24" height="24" />
    </span>
  );
}

export function PageSpinner({ label }: { label: string }) {
  return (
    <div className="page-loading">
      <Spinner label={label} large />
    </div>
  );
}

export function SectionSpinner({ label }: { label: string }) {
  return (
    <div className="section-loading">
      <Spinner label={label} large />
    </div>
  );
}
