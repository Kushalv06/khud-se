interface AcousticRingsProps {
  className?: string;
}

export function AcousticRings({ className = "" }: AcousticRingsProps) {
  return (
    <div
      className={`pointer-events-none select-none overflow-hidden text-[#0F1412] dark:text-[#F3F6F4] ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 1200 900"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        fill="none"
      >
        <g transform="translate(600 450)">
          <g className="animate-ring-breathe">
            <circle r="150" stroke="currentColor" strokeOpacity="0.06" strokeWidth="1" />
            <circle r="240" stroke="currentColor" strokeOpacity="0.05" strokeWidth="1" />
            <circle r="340" stroke="currentColor" strokeOpacity="0.045" strokeWidth="1" />
            <circle r="450" stroke="currentColor" strokeOpacity="0.038" strokeWidth="1" />
            <circle r="570" stroke="currentColor" strokeOpacity="0.03" strokeWidth="1" />
          </g>
          <g className="animate-ring-rotate-slow">
            <path
              d="M -290 -10 A 290 290 0 0 1 -10 -290"
              stroke="#10B981"
              strokeOpacity="0.16"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            <path
              d="M 290 10 A 290 290 0 0 1 10 290"
              stroke="#0284C7"
              strokeOpacity="0.12"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            <path
              d="M 180 -350 A 394 394 0 0 1 394 0"
              stroke="currentColor"
              strokeOpacity="0.06"
              strokeWidth="1"
              strokeDasharray="3 10"
              strokeLinecap="round"
            />
            <path
              d="M -180 350 A 394 394 0 0 1 -394 0"
              stroke="currentColor"
              strokeOpacity="0.06"
              strokeWidth="1"
              strokeDasharray="3 10"
              strokeLinecap="round"
            />
          </g>
        </g>
      </svg>
    </div>
  );
}
