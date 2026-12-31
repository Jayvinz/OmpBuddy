import { useId } from "react";

interface LogoProps {
  size?: number;
  className?: string;
}

/** OmpBuddy app mark from brand/svg/icon.svg: Buddy Green tile with π and two eyes. */
export function Logo({ size = 28, className }: LogoProps) {
  const gradientId = `ompbuddy-logo-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      fill="none"
      className={className}
      aria-label="OmpBuddy"
      role="img"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0B7F68" />
          <stop offset="1" stopColor="#129A62" />
        </linearGradient>
      </defs>
      <rect x="64" y="64" width="896" height="896" rx="224" fill={`url(#${gradientId})`} />
      <path d="M280 360 H744" stroke="#F7F2E7" strokeWidth="112" strokeLinecap="round" />
      <path d="M362 360 V720" stroke="#F7F2E7" strokeWidth="112" strokeLinecap="round" />
      <path d="M662 360 V720" stroke="#F7F2E7" strokeWidth="112" strokeLinecap="round" />
      <rect x="430" y="454" width="76" height="120" rx="38" fill="#F7F2E7" />
      <rect x="518" y="454" width="76" height="120" rx="38" fill="#F7F2E7" />
    </svg>
  );
}
