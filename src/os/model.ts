export const policies = ["FIFO", "SJF", "STCF", "Round Robin", "MLFQ", "Lottery"] as const;
export type Policy = typeof policies[number];
export type Job = {
  id: string;
  arrival: number;
  cpu: number;
  every: number;
  wait: number;
  estimate: number;
  tickets: number;
};
export type Settings = {
  jobs: Job[];
  quantum: number;
  allotments: number[];
  boost: number;
  ideal: boolean;
  seed: number;
};
export const defaults: Settings = {
  jobs: [
    { id: "P1", arrival: 0, cpu: 11, every: 0, wait: 3, estimate: 9, tickets: 40 },
    { id: "P2", arrival: 1, cpu: 5, every: 2, wait: 4, estimate: 3, tickets: 30 },
    { id: "P3", arrival: 3, cpu: 7, every: 0, wait: 3, estimate: 6, tickets: 20 },
    { id: "P4", arrival: 6, cpu: 4, every: 1, wait: 2, estimate: 2, tickets: 10 },
  ],
  quantum: 3, allotments: [4, 6], boost: 18, ideal: false, seed: 42,
};

function randomSequence(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function randomArrivals(jobs: Job[], seed: number) {
  const random = randomSequence(seed);
  const times = Array.from({ length: 12 }, (_, i) => i + 1);
  return jobs.map((job, i) => ({
    ...job, arrival: i === 0 ? 0 : times.splice(Math.floor(random() * times.length), 1)[0],
  }));
}

export type Process = Job & {
  state: "New" | "Ready" | "Running" | "Blocked" | "Terminated";
  used: number;
  burst: number;
  wake: number;
  first: number | null;
  completion: number | null;
  level: number;
  spent: number;
  slice: number;
};
export type Tick = {
  time: number;
  processes: Process[];
  running: Process | null;
  ready: Process[];
  decision: string;
  events: string[];
  reason: "exit" | "io" | "timer" | "preempt" | "boost" | null;
  draw: { ticket: number; total: number; ranges: { id: string; start: number; end: number }[] } | null;
};

export function rank(p: Process, ideal: boolean) {
  if (ideal) return Math.min(p.cpu - p.used, p.every ? p.every - p.burst : Infinity);
  return Math.max(1, p.estimate - p.burst);
}

// One snapshot per interval [time, time + 1), then the final clock boundary.
// Only execution and the optional ideal ranking can see the next burst end.
export function simulate(config: Settings, policy: Policy) {
  const { jobs, quantum, allotments, boost, ideal, seed } = config;
  const random = randomSequence(seed);
  const processes: Process[] = jobs.map(job => ({
    ...job, state: "New", used: 0, burst: 0, wake: 0, first: null,
    completion: null, level: 0, spent: 0, slice: 0,
  }));
  const ticks: Tick[] = [];
  const ready: Process[] = [];
  let running: Process | null = null;
  const feedback = policy === "MLFQ";
  const sliced = feedback || policy === "Round Robin" || policy === "Lottery";
  for (let time = 0; ; time++) {
    const events: string[] = [];
    let reason: Tick["reason"] = null;
    let draw: Tick["draw"] = null;
    let decision = "";
    // Charge the preceding interval before processing simultaneous arrivals.
    if (running) {
      const p: Process = running;
      p.used++;
      p.slice++;
      p.burst++;
      p.spent++;
      if (p.used === p.cpu) {
        p.state = "Terminated";
        p.completion = time;
        reason = "exit";
        events.push(`${p.id} exits.`);
        running = null;
      } else {
        const exhausted = feedback && p.spent === allotments[p.level];
        if (exhausted) {
          p.level++;
          p.spent = 0;
          events.push(`${p.id} uses its allotment and drops to Q${p.level}.`);
        }
        if (p.every && p.burst === p.every) {
          p.estimate = (p.estimate + p.burst) / 2;
          p.burst = 0;
          p.state = "Blocked";
          p.wake = time + p.wait;
          p.slice = 0;
          reason = "io";
          events.push(`${p.id} blocks for I/O until t = ${p.wake}.`);
          running = null;
        } else if (sliced && (exhausted || p.slice === quantum)) {
          reason = "timer";
          if (!exhausted) events.push(`${p.id} reaches the end of its slice.`);
        }
      }
    }
    for (const p of processes) {
      const arrival = p.state === "New" && time === p.arrival;
      if (arrival || (p.state === "Blocked" && time === p.wake)) {
        events.push(arrival ? `${p.id} arrives.` : `${p.id} completes I/O and rejoins the queue.`);
        p.state = "Ready";
        ready.push(p);
      }
    }
    if (feedback && time > 0 && time % boost === 0 && processes.some(p => p.state === "Ready" || p.state === "Running" || p.state === "Blocked")) {
      for (const p of processes) {
        if (p.state === "New" || p.state === "Terminated") continue;
        p.level = p.spent = p.slice = 0;
      }
      if (running) reason = "boost";
      events.push("Priority boost to Q0. Blocked jobs still wait for I/O.");
    }
    if (running) {
      const current: Process = running;
      if (!reason && ready.some(p => (feedback && p.level < current.level) ||
          (policy === "STCF" && rank(p, ideal) < rank(current, ideal)))) {
        reason = "preempt";
        events.push(`${current.id} is preempted.`);
      }
      if (reason) {
        current.state = "Ready";
        if (reason === "preempt" && feedback) {
          // A higher queue interrupted this slice. Resume its balance first.
          ready.unshift(current);
        } else {
          current.slice = 0;
          ready.push(current);
        }
        running = null;
      }
    }
    if (feedback) ready.sort((a, b) => a.level - b.level);
    if (policy === "SJF" || policy === "STCF") ready.sort((a, b) => rank(a, ideal) - rank(b, ideal));
    if (!running && ready.length) {
      let index = 0;
      if (policy === "Lottery") {
        let total = 0;
        const ranges = ready.map(p => {
          const start = total + 1;
          total += p.tickets;
          return { id: p.id, start, end: total };
        });
        const ticket = 1 + Math.floor(random() * total);
        index = ranges.findIndex(r => ticket <= r.end);
        draw = { ranges, total, ticket };
      }
      running = ready.splice(index, 1)[0];
      running.state = "Running";
      running.first ??= time;
      const id = running.id;
      if (draw) decision = `Ticket ${draw.ticket} of ${draw.total} belongs to ${id}.`;
      else if (feedback) decision = `${id} leads Q${running.level}, the highest nonempty queue.`;
      else if (policy === "SJF" || policy === "STCF") {
        decision = `${id} has the shortest ${ideal ? "known" : "estimated"} ${policy === "STCF" ? "remaining " : ""}burst (${Number(rank(running, ideal).toFixed(2))} ticks).`;
      } else decision = `${id} is first in the ready queue.`;
    } else if (running) {
      decision = policy === "STCF" ? `No ready job outranks ${running.id}.`
        : sliced ? `${running.id} continues its slice.` : `${running.id} keeps the CPU until it blocks or exits.`;
    } else {
      decision = processes.every(p => p.state === "Terminated") ? "All processes have finished." : "No process is ready. The CPU waits.";
    }
    ticks.push(structuredClone({ time, processes, running, ready, decision, events, reason, draw }));
    if (processes.every(p => p.state === "Terminated")) break;
  }
  const metrics = processes.map(({ id, arrival, first, completion }) => ({
    id, arrival, first: first!, completion: completion!,
    turnaround: completion! - arrival, response: first! - arrival,
  }));
  return {
    ticks, metrics,
    turnaround: metrics.reduce((sum, p) => sum + p.turnaround, 0) / jobs.length,
    response: metrics.reduce((sum, p) => sum + p.response, 0) / jobs.length,
  };
}
