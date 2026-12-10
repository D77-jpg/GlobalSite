import { useId } from "react";

export function GlobalSiteLogo({
  size = 30,
  className = "gs-brand-svg",
}: {
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const bgId = `gs-bg-${uid}`;
  const sheenId = `gs-sheen-${uid}`;
  const glowId = `gs-glow-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={bgId}
          x1="3"
          y1="2"
          x2="29"
          y2="30"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#6366F1" />
          <stop offset="55%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#312E81" />
        </linearGradient>
        <linearGradient
          id={sheenId}
          x1="16"
          y1="0"
          x2="16"
          y2="18"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <radialGradient
          id={glowId}
          cx="22.8"
          cy="9.4"
          r="4.6"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#2DD4BF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8.5" fill={`url(#${bgId})`} />
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8.5" fill={`url(#${sheenId})`} />
      <rect
        x="0.75"
        y="0.75"
        width="30.5"
        height="30.5"
        rx="8.5"
        stroke="#FFFFFF"
        strokeOpacity="0.24"
        strokeWidth="1"
      />
      <path
        d="M16 7.7C12.3 10.6 12.3 21.4 16 24.3"
        stroke="#FFFFFF"
        strokeOpacity="0.48"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <path
        d="M8.3 16H14.2"
        stroke="#FFFFFF"
        strokeOpacity="0.38"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
      <path
        d="M19.8 8.6A8.3 8.3 0 1 0 24.3 16H17.2"
        stroke="#FFFFFF"
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="22.8" cy="9.4" r="4.4" fill={`url(#${glowId})`} />
      <circle cx="22.8" cy="9.4" r="2.25" fill="#2DD4BF" />
    </svg>
  );
}
