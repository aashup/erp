/** The ERP X logo. "ERP" takes the text colour; the X keeps its own colours. Source files: branding/ */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 393 100" role="img" aria-label="ERP X" className={className}>
      <g fill="currentColor" fillRule="evenodd">
        <path d="M0 0H66V20H20V40H60V60H20V80H66V100H0Z" />
        <path d="M86 0H130A35 35 0 0 1 140.6 68.36L165.4 100H141L118 70H106V100H86ZM106 20V50H130A15 15 0 0 0 130 20Z" />
        <path d="M184 0H228A35 35 0 0 1 228 70H204V100H184ZM204 20V50H228A15 15 0 0 0 228 20Z" />
      </g>
      <g transform="translate(293)">
        <path className="fill-[#2563eb] dark:fill-[#60a5fa]" d="M70 0H100L30 100H0ZM0 0H30L46.5 23.57L31.5 45Z" />
        <path className="fill-[#f59e0b] dark:fill-[#fbbf24]" d="M100 100H70L53.5 76.43L68.5 55Z" />
      </g>
    </svg>
  );
}
