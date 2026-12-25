import { cn } from "../../utils/cn";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <svg
        width="26"
        height="26"
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <rect width="28" height="28" rx="8" fill="var(--accent)" />
        <circle cx="14" cy="15.5" r="7" fill="white" fillOpacity="0.96" />
        <path
          d="M14 6.5C15.6 8.2 17.5 8.5 18.8 8.3C17.8 9.9 16 10.7 14 10.7C12 10.7 10.2 9.9 9.2 8.3C10.5 8.5 12.4 8.2 14 6.5Z"
          fill="#14532d"
        />
        <circle cx="14" cy="15.5" r="2.2" fill="var(--accent)" />
      </svg>
      <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0">
        Tomato Live
      </span>
    </span>
  );
}
