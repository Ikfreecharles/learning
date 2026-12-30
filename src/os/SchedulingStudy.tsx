import { useMemo, useState } from "react";
import { policies, rank, simulate, type Policy, type Settings } from "./model";
import { Setting, Timeline, usePlayback, Workload, type Experiment } from "./Shared";

const descriptions = {
  FIFO: "First in, first out. Run the oldest ready job until it blocks or finishes. Returning jobs join the tail.",
  SJF: "Shortest job first. Choose the shortest CPU burst and let it run until it blocks or finishes.",
  STCF: "Shortest time to completion first. A shorter remaining CPU burst preempts the current job. Ties keep the current job running.",
  "Round Robin": "Give each ready process a turn. At the end of its slice, an unfinished process rejoins the tail of the queue.",
  MLFQ: "Multi-level feedback queue. Run the highest nonempty queue first, using Round Robin within each level. New jobs enter Q0.",
  Lottery: "Draw one ticket among ready jobs for each slice. A process with more tickets has a greater chance of winning.",
};

export default function SchedulingStudy({ settings, update }: Experiment) {
  const [policy, select] = useState<Policy>("FIFO");
  const { ticks, metrics, turnaround, response } = useMemo(() => simulate(settings, policy), [policy, settings]);
  const { index, controls, seek, pause } = usePlayback(ticks.length - 1, settings);
  function apply(patch: Partial<Settings>) { seek(0); update(patch); }
  const tick = ticks[index];
  const { running, ready, processes, events } = tick;
  const ranked = policy === "SJF" || policy === "STCF";
  const feedback = policy === "MLFQ";
  const lottery = policy === "Lottery";
  const sliced = feedback || lottery || policy === "Round Robin";
  const lastDraw = lottery ? ticks.slice(0, index + 1).findLast(t => t.draw) : null;
  const draw = lastDraw?.draw;
  return <>
    <p className="os-description">Switch policies to replay the same four jobs. Select a tick to inspect the ready queue and the scheduler’s decision.</p>
    <div className="os-policies" role="group" aria-label="Scheduling policy">{policies.map(p =>
      <button key={p} aria-pressed={p === policy} onClick={() => { seek(0); select(p); }}>{p}</button>
    )}</div>
    <div className="os-bar">
      {controls}
      {sliced && <Setting label="Time slice" value={settings.quantum} max={10} change={quantum => apply({ quantum })} />}
      {feedback && <>
        {settings.allotments.map((value, i) => <Setting key={i} label={`Q${i} allotment`} value={value} max={20}
          change={v => apply({ allotments: settings.allotments.map((n, k) => k === i ? v : n) })} />)}
        <Setting label="Boost S" value={settings.boost} max={60} change={boost => apply({ boost })} />
      </>}
      {ranked && <label>Burst length <select value={settings.ideal ? "known" : "estimated"}
        onChange={e => apply({ ideal: e.target.value === "known" })}>
        <option value="estimated">Estimated</option><option value="known">Known - ideal</option>
      </select></label>}
      <Workload settings={settings} pause={pause} apply={apply} />
      <output>t = {index} / {ticks.length - 1}</output>
    </div>
    <div className="os-scheduler">
      <section>
        <h2>{feedback ? "Ready queues" : "Ready queue"} <small>{feedback ? "High to low - used / allotment" : ranked ? "Shortest first - ticks" : lottery ? "Tickets" : "Head → tail"}</small></h2>
        {(feedback ? [0, 1, 2] : [0]).map(level => {
          const queue = ready.filter(p => p.level === level);
          return <div className="os-queue" key={level}>
            {feedback && <b>Q{level}</b>}
            {queue.length === 0 && <small>Empty</small>}
            {queue.map(p => <span key={p.id}>{p.id}
              {ranked && " - " + Number(rank(p, settings.ideal).toFixed(2))}
              {feedback && ` - ${p.spent}/${settings.allotments[p.level] ?? "∞"}`}
              {lottery && " - " + p.tickets}
            </span>)}
          </div>;
        })}
        <p>Blocked - {processes.filter(p => p.state === "Blocked").map(p => `${p.id} until ${p.wake}`).join(", ") || "NULL"}</p>
        <p>New - {processes.filter(p => p.state === "New").map(p => `${p.id} at ${p.arrival}`).join(", ") || "NULL"}</p>
      </section>
      <span className="os-arrow" aria-hidden="true" />
      <section>
        <h2>{policy} scheduler</h2>
        <p>{descriptions[policy]}</p>
        {ranked && <p>{settings.ideal ? "Ideal mode reveals the next CPU burst to the scheduler." : "After I/O, predict the next burst by averaging the last burst and its estimate. Remaining estimates have a one-tick minimum."}</p>}
        {feedback && <p>CPU time accumulates across I/O. Using the full allotment moves a job down one level. Every {settings.boost} ticks all unfinished arrivals return to Q0, including blocked jobs. Next boost at t = {(Math.floor(index / settings.boost) + 1) * settings.boost}.</p>}
        {draw && <div>
          <b>Draw at t = {lastDraw.time} - {draw.ticket} / {draw.total}</b>
          <div className="os-ticket">{draw.ranges.map(r => <span key={r.id} style={{ flex: r.end - r.start + 1 }} />)}
            <i style={{ left: (draw.ticket - 0.5) / draw.total * 100 + "%" }} /></div>
          <small>{draw.ranges.map(r => r.id + " " + r.start + "–" + r.end).join(" - ")}</small>
        </div>}
      </section>
      <span className="os-arrow" aria-hidden="true" />
      <a href="#virtualization" className="os-cpu">
        <span>CPU virtualization ↗</span>
        <strong>{running?.id ?? "Idle"}</strong>
        {running && <span>{sliced ? `Slice ${running.slice + 1} / ${settings.quantum}` : `${running.used} ticks used`}</span>}
        {running && feedback && <span>Q{running.level} - {running.spent}/{settings.allotments[running.level] ?? "∞"} used</span>}
      </a>
    </div>
    <div className="os-event" role="status"><b>t = {index}</b> {events.join(" ")} {tick.decision}</div>
    <Timeline ticks={ticks} time={index} jump={seek} />
    <div className="os-results">
      <section>
        <h2>Full run - {policy} <small>Time in ticks</small></h2>
        <div className="os-scroll"><table>
          <thead><tr>{["PID", "Arrival", "First run", "Completion", "Turnaround", "Response"].map(name => <th key={name}>{name}</th>)}</tr></thead>
          <tbody>{metrics.map(m => <tr key={m.id} className={running?.id === m.id ? "current" : ""}>
            <th>{m.id}</th>
            {[m.arrival, m.first, m.completion].map((time, j) => <td key={j}><button className="os-link" onClick={() => seek(time)}>{time}</button></td>)}
            <td>{m.turnaround}</td><td>{m.response}</td>
          </tr>)}</tbody>
          <tfoot><tr><th colSpan={4}>Average</th><td>{turnaround}</td><td>{response}</td></tr></tfoot>
        </table></div>
      </section>
      <section>
        <h2>Scheduling metrics</h2>
        <p>T<sub>turnaround</sub> = T<sub>completion</sub> − T<sub>arrival</sub></p>
        <p>T<sub>response</sub> = T<sub>first run</sub> − T<sub>arrival</sub></p>
        <p>Turnaround includes time blocked for I/O. Response measures the initial wait for the CPU.</p>
        <small>One tick is one unit of CPU time. Kernel work has zero cost here. Independent I/O requests can overlap. Select an underlined time to jump to it.</small>
      </section>
    </div>
  </>;
}
