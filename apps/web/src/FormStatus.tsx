export function FormStatus({ shown, children }: { shown: boolean; children: string }) {
  return (
    <span className="form-status">
      <span data-reserve={children} />
      <span role="status">{shown && children}</span>
    </span>
  );
}
