// The line icons of the prototypes: 15-unit grid, 1.25 stroke, no fill. Where an icon is not
// drawn here, lucide at strokeWidth 1.5 is the stand-in.

type IconProps = { size?: number } & React.SVGProps<SVGSVGElement>;

const base = (size: number, props: React.SVGProps<SVGSVGElement>) => ({
  width: size,
  height: size,
  viewBox: '0 0 15 15',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.25,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  ...props,
});

export const IconHome = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M2.5 7 7.5 2.5 12.5 7v5.5H9.2V9.2H5.8v3.3H2.5Z" /></svg>
);
export const IconGrid = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}>
    <rect x="2.5" y="2.5" width="4" height="4" rx=".6" /><rect x="8.5" y="2.5" width="4" height="4" rx=".6" />
    <rect x="2.5" y="8.5" width="4" height="4" rx=".6" /><rect x="8.5" y="8.5" width="4" height="4" rx=".6" />
  </svg>
);
/** A solid: the structure viewer. */
export const IconCube = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M7.5 1.8 12.4 4.6v5.8L7.5 13.2 2.6 10.4V4.6Z" /><path d="M2.6 4.6 7.5 7.4l4.9-2.8M7.5 7.4v5.8" /></svg>
);
/** Rows with a marker: chains and their alignment. */
export const IconSequence = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M2 4h11M2 7.5h11M2 11h11" /><path d="M5 2.5v10" strokeWidth="1" /></svg>
);
/** A page with its left panel marked: show or hide the side panel. */
export const IconSidePanel = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><rect x="2" y="2.5" width="11" height="10" rx=".8" /><path d="M6 2.5v10" /></svg>
);
export const IconExport = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M7.5 2v7.5M4.5 6.5l3 3 3-3M2.5 12.5h10" /></svg>
);
export const IconTheme = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><circle cx="7.5" cy="7.5" r="5" /><path d="M7.5 2.5a5 5 0 0 1 0 10Z" fill="currentColor" stroke="none" /></svg>
);
export const IconMail = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M2 4h11v7.5H2Z" /><path d="m2 4.5 5.5 4 5.5-4" /></svg>
);
export const IconFilter = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M2 3h11L8.8 8v4.2L6.2 13V8Z" /></svg>
);
/** A sheet with lines: an entry's record. */
export const IconEntry = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M3 2.5h6.5L12 5v7.5H3Z" /><path d="M5.2 6.5h4.6M5.2 8.5h4.6M5.2 10.5h2.8" /></svg>
);
export const IconTarget = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><circle cx="7.5" cy="7.5" r="4.5" /><circle cx="7.5" cy="7.5" r="1" fill="currentColor" /></svg>
);
export const IconExpand = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M2.5 5.5v-3h3M12.5 5.5v-3h-3M2.5 9.5v3h3M12.5 9.5v3h-3" /></svg>
);
export const IconSliders = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}>
    <path d="M2 4.5h11M2 10.5h11" />
    <circle cx="5.5" cy="4.5" r="1.4" fill="var(--hb-page)" /><circle cx="9.5" cy="10.5" r="1.4" fill="var(--hb-page)" />
  </svg>
);
export const IconCamera = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M2 4.5h2.5l1-1.5h4l1 1.5H13V12H2Z" /><circle cx="7.5" cy="8" r="2" /></svg>
);
export const IconEye = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M1.5 7.5S3.8 3.5 7.5 3.5s6 4 6 4-2.3 4-6 4-6-4-6-4Z" /><circle cx="7.5" cy="7.5" r="1.7" /></svg>
);
export const IconEyeOff = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M1.5 7.5S3.8 3.5 7.5 3.5s6 4 6 4-2.3 4-6 4-6-4-6-4Z" /><path d="M2.5 12.5l10-10" /></svg>
);
export const IconClose = ({ size = 15, ...p }: IconProps) => (
  <svg {...base(size, p)}><path d="M4 4l7 7M11 4l-7 7" /></svg>
);
