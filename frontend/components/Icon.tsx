import type { CSSProperties } from "react";

export type IconName =
  | "dashboard"
  | "bolt"
  | "calendar"
  | "alert"
  | "bell"
  | "clock"
  | "users"
  | "book"
  | "lock"
  | "chart"
  | "scale"
  | "door"
  | "sliders"
  | "shield"
  | "check"
  | "arrow"
  | "spark"
  | "upload"
  | "layout";

const PATHS: Record<IconName, React.ReactNode> = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1.6" />
      <rect x="14" y="3" width="7" height="5" rx="1.6" />
      <rect x="14" y="12" width="7" height="9" rx="1.6" />
      <rect x="3" y="16" width="7" height="5" rx="1.6" />
    </>
  ),
  bolt: <path d="M13 2 4.5 13.5H10l-1 8.5 8.5-11.5H12l1-8.5Z" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.2" />
      <path d="M8 3v4M16 3v4M3 11h18" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.2 2.7 20h18.6L12 3.2Z" />
      <path d="M12 9.5v4.5M12 17.3h.01" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8.5a6 6 0 1 0-12 0c0 6.5-2.5 7.5-2.5 7.5h17S18 15 18 8.5" />
      <path d="M10.4 20a2 2 0 0 0 3.2 0" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  users: (
    <>
      <circle cx="9.2" cy="8" r="3.4" />
      <path d="M2.8 20a6.4 6.4 0 0 1 12.8 0" />
      <path d="M16.2 5a3.4 3.4 0 0 1 0 6.2M18 20a6.4 6.4 0 0 0-2.6-5.2" />
    </>
  ),
  book: (
    <>
      <path d="M4.5 4.5A2.5 2.5 0 0 1 7 2h12.5v20H7a2.5 2.5 0 0 1-2.5-2.5v-15Z" />
      <path d="M8 2v20M12 7h4M12 11h4" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2.4" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14.5v2.5" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20V11M10 20V4M16 20v-6M22 20H2" />
    </>
  ),
  scale: (
    <>
      <path d="M12 3v18M7.5 21h9M4.5 7h15" />
      <path d="M4.5 7 2 13.5h5L4.5 7ZM19.5 7 17 13.5h5L19.5 7Z" />
    </>
  ),
  door: (
    <>
      <path d="M4 21h16M6 21V3h12v18" />
      <circle cx="14.6" cy="12" r="1" />
    </>
  ),
  sliders: (
    <>
      <path d="M3 6h9M18 6h3M3 12h3M12 12h9M3 18h9M18 18h3" />
      <circle cx="15" cy="6" r="2.2" />
      <circle cx="9" cy="12" r="2.2" />
      <circle cx="15" cy="18" r="2.2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 2.4 4 5.4v6.1c0 5 3.4 9 8 10.9 4.6-1.9 8-5.9 8-10.9V5.4l-8-3Z" />
      <path d="m8.8 11.8 2.3 2.4 4.2-4.6" />
    </>
  ),
  check: <path d="m4.5 12.5 5 5L20 6.5" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  spark: (
    <path d="M12 2.8v3.4M12 17.8v3.4M2.8 12h3.4M17.8 12h3.4M5.5 5.5l2.4 2.4M16.1 16.1l2.4 2.4M18.5 5.5l-2.4 2.4M8 16.1l-2.5 2.4" />
  ),
  upload: (
    <>
      <path d="M12 16V4M7.5 8.5 12 4l4.5 4.5" />
      <path d="M4 15v3.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V15" />
    </>
  ),
  layout: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2.4" />
      <path d="M3 9h18M9 21V9" />
    </>
  ),
};

export default function Icon({
  name,
  size = 22,
  className,
  style,
}: {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
