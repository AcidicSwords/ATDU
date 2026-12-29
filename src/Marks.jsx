const paths = {
  wager: "M4 5h16a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 4 5ZM12 5v14M6 12h2.5m7 0H18",
  today: "M2 17h20M5 20h14M6.5 14.5a5.5 5.5 0 1 1 11 0M12 2v3M3.5 6l2 2m15-2-2 2M1.5 13H3m18 0h1.5",
  coin: "M21.5 10a9.5 6.5 0 1 1-19 0 9.5 6.5 0 0 1 19 0Zm0 0v4a9.5 6.5 0 0 1-19 0v-4M7 15.5v3.75m5-2.5v3.7m5-4.95v3.75M8 10l4-2.75L16 10l-4 2.75Z",
  ledger: "M6 3.5h12A1.5 1.5 0 0 1 19.5 5v14a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5ZM8.5 4v16M12 8h4m-4 4h4m-4 4h2",
  rules: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14",
  plus: "M12 4.5v15M4.5 12h15",
  close: "M5 5l14 14M5 19 19 5",
  edit: "m16 4 4 4M4 20l4.5-1L21 6.5 17.5 3 5 15.5 4 20Z",
  retire: "M3 4h18v4H3zM5 8v12h14V8m-9 4h4",
  restore: "M3 4v6h6M3 10a9 9 0 1 1 2.5 8",
  export: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  next: "M4 12h16M13 5l7 7-7 7",
  back: "M20 12H4m7-7-7 7 7 7",
  sound: "M3 9h4l5-4v14l-5-4H3ZM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14",
  mute: "M3 9h4l5-4v14l-5-4H3Zm13 1 5 5m0-5-5 5",
};

export function Icon({ name }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

// Two equal outlines, reflected about one axis.
export function Mark() {
  return <img className="mark" width="46" height="36" src={`${import.meta.env.BASE_URL}icons/mark.svg`} alt="" />;
}

function SideLines({ side }) {
  return (
    <g className={side === "A" ? "ink-a" : "ink-b"} transform={side === "A" ? undefined : "scale(-1 1)"}>
      <g transform="translate(-64 0)" stroke="currentColor">
        <g className="field-figure__lines" strokeWidth=".85">
          {Array.from({ length: 36 }, (_, i) => (
            <rect
              key={i} x="-47" y="-70" width="94" height="140" rx={18 + i * 0.4}
              transform={`rotate(${2 * i - 47})`} opacity={0.17 + 0.78 * (1 - i / 35) ** 6 + 0.44 * (i / 35) ** 4}
            />
          ))}
        </g>
        <circle r="18" fill="currentColor" fillOpacity=".09" strokeOpacity=".65" />
        <text y="7" fontSize="20" fontWeight="550" stroke="none" fill="currentColor" textAnchor="middle" transform={side === "B" ? "scale(-1 1)" : undefined}>{side}</text>
      </g>
    </g>
  );
}

function DayLines() {
  return (
    <g className="day-lines" strokeWidth=".95">
      <g stroke="var(--accent)">
        {Array.from({ length: 38 }, (_, i) => {
          const angle = Math.PI * i / 19;
          const r = 70 + 22 * Math.cos(angle);
          const h = 65 + 20 * Math.sin(angle);
          return <path key={i} opacity={i % 9 ? .31 : .75} d={`M${-r} 10a${r} ${h} 0 0 1 ${2 * r} 0`} />;
        })}
        <path strokeWidth="1.3" d="M0 -84v-12M-102 -22l-11 -3m215 3 11 -3M-67 -66l-8 -9m142 9 8 -9" />
      </g>
      <g stroke="var(--muted)">
        {Array.from({ length: 14 }, (_, i) => {
          const r = 130 - 7 * i;
          return <path key={i} opacity={.72 - i * .026} d={`M${-r} ${18 + 4 * i}h${r * 2}`} />;
        })}
      </g>
    </g>
  );
}

function LedgerLines() {
  return ["A", "B"].map((side) => (
    <g className={side === "A" ? "ink-a" : "ink-b"} key={side} transform={side === "B" ? "scale(-1 1)" : undefined}>
      <g className="ledger-lines" stroke="currentColor">
        {Array.from({ length: 26 }, (_, i) => (
          <path key={i} opacity={i % 5 ? .27 : .73}
            d={`M-3 ${-30 + i * 4}q-48 -54 -112 ${-22 + .45 * i}v${110 - i * 4.4}`} />
        ))}
      </g>
    </g>
  ));
}

export function FieldFigure({ name, children }) {
  return (
    <div className="field-figure" aria-hidden="true">
      <svg viewBox="-215 -118 430 236" fill="none">
        <path stroke="currentColor" opacity=".25" strokeDasharray="2 5" d="M-210 0H210M0-118V118" />
        <path stroke="currentColor" opacity=".72" d="M-160 -90h8m-4-4v8M160 -90h-8m4-4v8M-160 90h8m-4-4v8M160 90h-8m4-4v8" />
        {name === "wager" && <><SideLines side="A" /><SideLines side="B" /></>}
        {name === "today" && <DayLines />}
        {name === "coin" && (
          <g stroke="currentColor">
            <circle r="92" strokeDasharray="1.1 2.11" strokeWidth="7" opacity=".52" />
            <circle r="85" opacity=".65" />
          </g>
        )}
        {name === "ledger" && <LedgerLines />}
      </svg>
      {children}
    </div>
  );
}
