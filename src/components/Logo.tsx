interface LogoProps {
  size?: number;
  className?: string;
}

/** PiBuddy mark: dark disc with a π glyph and green spark (mirrors WorkBuddy's dark avatar disc). */
export function Logo({ size = 28, className }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-label="PiBuddy"
      role="img"
    >
      <circle cx="16" cy="16" r="16" fill="#1D2A23" />
      <path
        d="M9.5 11.8H22.5M12.6 11.8V21.4M19.4 11.8V21.4"
        stroke="#D9F7E6"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx="23.2" cy="9.4" r="2.1" fill="#0CBF5B" />
    </svg>
  );
}
