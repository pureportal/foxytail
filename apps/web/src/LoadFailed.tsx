export function LoadFailed({ retry }: { retry: () => void }) {
  return (
    <div className="page-loading">
      <button type="button" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
