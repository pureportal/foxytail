export function StableLabel({ value, options }: { value: string; options: readonly string[] }) {
  return (
    <span className="stable-label">
      {options.map((option) =>
        option === value ? (
          <span key={option}>{option}</span>
        ) : (
          <span key={option} data-reserve={option} />
        ),
      )}
    </span>
  );
}
