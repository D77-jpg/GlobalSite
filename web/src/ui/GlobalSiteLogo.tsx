import { useId } from "react";

/**
 * GlobalSite — 出海之帆 2.0 (The Web Voyager v2.0)
 * 1. Browser Window Sails  2. Global Maritime Hull & Waves  3. AI Navigation Star Beacon
 */
export function GlobalSiteLogo({
  size = 32,
  className = "gs-brand-svg",
}: {
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const id = (name: string) => `wv-${name}-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient
          id={id("star-glow")}
          cx="63"
          cy="17"
          r="18"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FDE047" stopOpacity="0.82" />
          <stop offset="50%" stopColor="#F59E0B" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id={id("star-fill")}
          x1="63"
          y1="5"
          x2="63"
          y2="29"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FEF9C3" />
          <stop offset="48%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
        <linearGradient
          id={id("sail-main")}
          x1="42"
          y1="30"
          x2="86"
          y2="86"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="38%" stopColor="#7DD3FC" />
          <stop offset="76%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>
        <linearGradient
          id={id("sail-back")}
          x1="22"
          y1="40"
          x2="52"
          y2="88"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="55%" stopColor="#1D4ED8" />
          <stop offset="100%" stopColor="#172554" />
        </linearGradient>
        <linearGradient
          id={id("sail-jib")}
          x1="88"
          y1="40"
          x2="108"
          y2="84"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#F0F9FF" />
          <stop offset="45%" stopColor="#7DD3FC" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient
          id={id("hull")}
          x1="30"
          y1="82"
          x2="102"
          y2="108"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#1E40AF" />
          <stop offset="48%" stopColor="#0F2954" />
          <stop offset="100%" stopColor="#08142B" />
        </linearGradient>
        <linearGradient
          id={id("rim")}
          x1="26"
          y1="88"
          x2="112"
          y2="74"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="55%" stopColor="#BAE6FD" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </linearGradient>
        <linearGradient
          id={id("wave-front")}
          x1="20"
          y1="106"
          x2="112"
          y2="118"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="42%" stopColor="#38BDF8" />
          <stop offset="78%" stopColor="#BAE6FD" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient
          id={id("wave-back")}
          x1="26"
          y1="100"
          x2="108"
          y2="112"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="58%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#7DD3FC" />
        </linearGradient>
      </defs>

      {/* Masts & Bowsprit */}
      <path d="M40 36V90" stroke="#7DD3FC" strokeWidth="2.6" strokeLinecap="round" opacity="0.85" />
      <path d="M63 25V90" stroke="#BAE6FD" strokeWidth="3" strokeLinecap="round" />
      <path d="M84 42V88" stroke="#7DD3FC" strokeWidth="2.4" strokeLinecap="round" opacity="0.85" />
      <path d="M95 85L117 72" stroke={`url(#${id("rim")})`} strokeWidth="3.2" strokeLinecap="round" />

      {/* Aft Browser Sail */}
      <path
        d="M24 44C34 45 43 47 50 51C47 62 46 73 48 85C39 84 30 82 22 79C26 67 27 55 24 44Z"
        fill={`url(#${id("sail-back")})`}
        stroke="#60A5FA"
        strokeOpacity="0.5"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M25.5 51.5C33.5 52.5 41 54 48.2 56.5" stroke="#BAE6FD" strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M29 61L42 63.5M28 69L41 71.5" stroke="#BAE6FD" strokeOpacity="0.34" strokeWidth="2.2" strokeLinecap="round" />

      {/* Front Sweeping Jib Sail */}
      <path
        d="M84 42C97 51 107 64 111 78C101 75 91 74 82 76C86 64 87 52 84 42Z"
        fill={`url(#${id("sail-jib")})`}
        stroke="#E0F2FE"
        strokeOpacity="0.72"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M88 53C95 59 101 66 105 74" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.3" strokeLinecap="round" />

      {/* Main Top Browser-Window Sail */}
      <path
        d="M46 31C59 33 71 36 81 40C79 47 79 52 81 58C70 55 58 53 45 52C48 45 48 38 46 31Z"
        fill={`url(#${id("sail-main")})`}
        stroke="#E0F2FE"
        strokeOpacity="0.82"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M47 38C59 39.5 70 42 79.8 45.5" stroke="#0F2954" strokeOpacity="0.55" strokeWidth="1.4" />
      <circle cx="51.5" cy="35" r="1.35" fill="#F0F9FF" />
      <circle cx="56" cy="35.7" r="1.35" fill="#BAE6FD" />
      <circle cx="60.5" cy="36.5" r="1.35" fill="#7DD3FC" />
      <path d="M51 44.5L63 46.2M66.5 46.8L75 48.4" stroke="#F0F9FF" strokeOpacity="0.72" strokeWidth="2.4" strokeLinecap="round" />

      {/* Main Lower Browser-Window Sail */}
      <path
        d="M41 56C56 57.5 71 60 85 65C82 74 82 81 84 89C69 86 54 84 39 83C43 74 43 65 41 56Z"
        fill={`url(#${id("sail-main")})`}
        stroke="#E0F2FE"
        strokeOpacity="0.88"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M42.5 64C56.5 65.5 70.5 68 83.2 72" stroke="#0F2954" strokeOpacity="0.55" strokeWidth="1.5" />
      <circle cx="47.5" cy="60.2" r="1.45" fill="#FFFFFF" />
      <circle cx="52.5" cy="60.9" r="1.45" fill="#BAE6FD" />
      <circle cx="57.5" cy="61.6" r="1.45" fill="#7DD3FC" />
      <path d="M47 70.5L56 71.8L55 80L46 78.8Z" fill="#0F2954" fillOpacity="0.34" stroke="#E0F2FE" strokeOpacity="0.52" strokeWidth="1" />
      <path d="M59.5 72.3L77.5 75.5L76.3 83.2L58.5 80.5Z" fill="#F0F9FF" fillOpacity="0.36" stroke="#FFFFFF" strokeOpacity="0.62" strokeWidth="1" />

      {/* Ship Hull */}
      <path
        d="M27 89C45 92 73 91 103 80C99 93 90 102 74 106C56 109 39 104 29 94C27.5 92.5 27 90.8 27 89Z"
        fill={`url(#${id("hull")})`}
        stroke={`url(#${id("rim")})`}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M32 94.5C51 97.5 74 95.5 96.5 86.5" stroke="#7DD3FC" strokeOpacity="0.62" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="52" cy="99.5" r="1.6" fill="#BAE6FD" />
      <circle cx="62" cy="100" r="1.6" fill="#BAE6FD" />
      <circle cx="72" cy="99" r="1.6" fill="#BAE6FD" />

      {/* Layered Maritime Waves */}
      <path
        d="M22 108C34 100 48 103 60 107C72 111 86 108 104 97C99 108 87 115 71 116C52 117 37 110 22 108Z"
        fill={`url(#${id("wave-back")})`}
        opacity="0.92"
      />
      <path
        d="M16 114C31 105 47 109 62 114C78 119 95 114 110 104C103 116 88 123 68 122C49 121 34 114 16 114Z"
        fill={`url(#${id("wave-front")})`}
      />
      <path d="M38 111C49 111.5 60 115.5 74 116.5C86 117.2 96 113.5 104 108" stroke="#E0F2FE" strokeOpacity="0.75" strokeWidth="1.4" strokeLinecap="round" />

      {/* AI Navigation Star Beacon */}
      <circle cx="63" cy="17" r="16" fill={`url(#${id("star-glow")})`} />
      <path
        d="M63 5.5C64.4 12.2 67.8 15.6 74.5 17C67.8 18.4 64.4 21.8 63 28.5C61.6 21.8 58.2 18.4 51.5 17C58.2 15.6 61.6 12.2 63 5.5Z"
        fill={`url(#${id("star-fill")})`}
      />
      <circle cx="63" cy="17" r="2.2" fill="#FFFBEB" />
    </svg>
  );
}
