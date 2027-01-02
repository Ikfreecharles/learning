import { useMemo, useState } from "react";
import { ioTicks, policies, simulate, type Policy, type Settings } from "./model";
import { Setting, Timeline, usePlayback, Workload, type Experiment } from "./Shared";

const descriptions = {
  FIFO: "First in, first out. Run jobs in arrival order, including each job’s I/O.",
  SJF: "Shortest job first. When a job finishes, choose the ready job with the shortest total runtime.",
  STCF: "Shortest time to completion first. Compare the CPU and I/O time left at each arrival. On a tie, keep the current job running.",
  "Round Robin": "Give each ready process a turn. At the end of its slice, an unfinished process rejoins the tail of the queue.",
  MLFQ: "Multi-level feedback queue. Run the highest nonempty queue first, using Round Robin within each level. New jobs enter Q0.",
  Lottery: "Draw one ticket among ready jobs for each slice. A process with more tickets has a greater chance of winning.",
};

const metricRows = [
  ["arrival", "Arrival"], ["first", "First run"], ["completion", "Completion"],
  ["turnaround", "Turnaround"], ["response", "Response"],
] as const;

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
    <div className="os-scheduling-summary">
      <section>
        <h2>Parameters</h2>
        <p>1 CPU - {settings.jobs.length} processes</p>
        <p>Processes arrive at different times. Some use only the CPU and others also perform I/O.</p>
        <p>CPU time + I/O time = runtime (ticks)</p>
        <ul className="os-runtimes">{settings.jobs.map(job => {
          const io = ioTicks(job);
          return <li key={job.id}>{job.id} - {job.cpu} + {io} = <b>{job.cpu + io}</b></li>;
        })}</ul>
      </section>
      <section>
        <h2>Scheduling assumptions</h2>
        <ul className="os-assumptions">
          <li>Each process has the same runtime across all policies.</li>
          {sliced ? <>
            <li>The scheduler does not know job runtimes in advance.</li>
            <li>Jobs share the CPU in time slices.</li>
            <li>Jobs block during I/O, so another job can run.</li>
          </> : <>
            <li>CPU and I/O times are known in advance.</li>
            <li>I/O counts toward runtime without blocking the job.</li>
            <li>{policy === "STCF"
              ? "A new job preempts the current job only if it needs less time than the current job has left."
              : "Once started, each job runs to completion."}</li>
          </>}
          <li>Kernel work takes zero ticks.</li>
        </ul>
      </section>
      <section>
        <h2>Scheduling metrics</h2>
        <p>T<sub>turnaround</sub> = T<sub>completion</sub> − T<sub>arrival</sub></p>
        <p>T<sub>response</sub> = T<sub>first run</sub> − T<sub>arrival</sub></p>
        <p>Turnaround includes CPU time, I/O time and time spent in the ready queue. Response measures the initial wait for the CPU.</p>
      </section>
    </div>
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
              {ranked && " - " + p.remaining}
              {feedback && ` - ${p.spent}/${settings.allotments[p.level] ?? "∞"}`}
              {lottery && " - " + p.tickets}
            </span>)}
          </div>;
        })}
        {sliced && <p>Blocked - {processes.filter(p => p.state === "Blocked").map(p => `${p.id} until ${p.wake}`).join(", ") || "NULL"}</p>}
        <p>New - {processes.filter(p => p.state === "New").map(p => `${p.id} at ${p.arrival}`).join(", ") || "NULL"}</p>
      </section>
      <span className="os-arrow" aria-hidden="true" />
      <section>
        <h2>{policy} scheduler</h2>
        <p>{descriptions[policy]}</p>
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
        {running && <span>{sliced ? `Slice ${running.slice + 1} / ${settings.quantum}` :
          `${running.inlineIO ? "I/O" : "CPU"} - ${running.remaining} ${running.remaining === 1 ? "tick" : "ticks"} left`}</span>}
        {running && feedback && <span>Q{running.level} - {running.spent}/{settings.allotments[running.level] ?? "∞"} used</span>}
      </a>
    </div>
    <div className="os-event" role="status"><b>t = {index}</b> {events.join(" ")} {tick.decision}</div>
    <div className="os-results">
      <Timeline ticks={ticks} time={index} jump={seek} includesIO={!sliced}>
        <small>Select a tick or an underlined time to inspect the scheduler’s decision.</small>
      </Timeline>
      <section>
        <h2>Full run - {policy}</h2>
        <div className="os-scroll"><table aria-label={`Full run - ${policy} in ticks`}>
          <thead><tr>
            <th scope="col">Ticks</th>
            {metrics.map(m => <th key={m.id} scope="col" className={running?.id === m.id ? "current" : ""}>{m.id}</th>)}
            <th scope="col">Avg</th>
          </tr></thead>
          <tbody>{metricRows.map(([field, label]) => <tr key={field}>
            <th scope="row">{label}</th>
            {metrics.map(m => <td key={m.id} className={running?.id === m.id ? "current" : ""}>
              {field === "turnaround" || field === "response" ? m[field] :
                <button className="os-link" aria-label={`${m.id} ${label} at tick ${m[field]}`} onClick={() => seek(m[field])}>{m[field]}</button>}
            </td>)}
            <td>{field === "turnaround" ? turnaround : field === "response" ? response : "—"}</td>
          </tr>)}</tbody>
        </table></div>
      </section>
    </div>
  </>;
}
