import { pids, type Mode } from "./model";

export const rowY = (i: number) => 90 + 77 * i;

export function Processes({ active, mode, switchTo }: {
  active: number; mode: Mode; switchTo: (pid: number) => void;
}) {
  return <g>
    <text x="69" y="32" fontWeight="600">Processes</text>
    {pids.map((pid, i) => <g key={pid} transform={`translate(4 ${rowY(i)})`}>
      {pid === active && <path className="alu-wire" d={mode === "linear" ? "M130 0H196" : `M130 0H163V${164 - rowY(i)}H196`}
        markerEnd={`url(#${mode}-on)`} />}
      <g className="pt-process" role="button" tabIndex={0} aria-pressed={pid === active}
        aria-label={`P${pid} - ${pid === active ? "Running" : "Ready"}`}
        onClick={() => switchTo(pid)} onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") { event.preventDefault(); switchTo(pid); }
        }}>
        <rect x="0" y="-26" width="130" height="52" />
        <text x="65" y="-4" fontWeight="600">P{pid}</text>
        <text x="65" y="15">{pid === active ? "Running" : "Ready"}</text>
      </g>
    </g>)}
  </g>;
}
