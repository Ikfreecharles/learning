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

export type Phase = "dispatch" | "restore" | "user" | "fault" | "timer" | "syscall" | "exit" | "save" | "wake" | "idle" | "done";
export type Context = { pc: string; sp: string; a0: number; t0: number };
export type Frame = {
  tick: Tick;
  phase: Phase;
  title: string;
  detail: string;
  owner: Process | null;
  saved: Context[];
  live: Context | null;
};

// A small visible subset of a synthetic user context. Each compute tick
// advances a four-byte instruction and updates two working registers.
export function context(p: Process): Context {
  const pid = Number(p.id.slice(1));
  return {
    pc: "0x" + (pid * 4096 + 4 * p.used).toString(16).toUpperCase(),
    sp: "0x" + (0xf000 - pid * 1024).toString(16).toUpperCase(),
    a0: pid * 10 + p.used, t0: p.used * pid,
  };
}

// Expand the Round Robin boundaries into kernel steps. They consume no
// simulated time, so arrival, CPU and completion times match both views.
export function execution(ticks: Tick[]) {
  const frames: Frame[] = [];
  let saved = ticks[0].processes.map(context);
  let demonstrated = false;
  for (const tick of ticks) {
    const { running, time, reason } = tick;
    const before = ticks[time - 1];
    const previous = before?.running;
    const outgoing = previous ? tick.processes.find(p => p.id === previous.id)! : null;
    const waiting = tick.processes.filter(p => p.state === "Ready").map(p => p.id);
    const next = running?.id;
    const switched = !previous || reason !== null;
    const woke = before?.processes.filter(p => p.state === "Blocked" && p.wake === time) ?? [];
    const boundary = { ...tick, running: switched ? null : running,
      ready: switched && running ? [running, ...tick.ready] : tick.ready,
      processes: tick.processes.map(p => switched && p.id === next ? { ...p, state: "Ready" as const } : p),
    };
    if (outgoing && reason) {
      const trap = reason === "io" ? "syscall" : reason === "exit" ? "exit" : "timer";
      const [title, detail] = {
        timer: ["Timer interrupt", `The timer interrupts ${outgoing.id} without its cooperation. Hardware enters kernel mode at the registered handler. The OS can now take back the CPU.`],
        syscall: ["System call - read", `${outgoing.id} requests I/O through a trap. The kernel checks the request, starts the device and blocks the caller until t = ${outgoing.wake}.`],
        exit: ["System call - exit", `${outgoing.id} has finished. The kernel retires its context and keeps the final values here for inspection.`],
      }[trap];
      const live = context(outgoing);
      frames.push({ tick: boundary, owner: outgoing, phase: trap, title, detail, saved, live });
      saved = saved.map((c, i) => tick.processes[i].id === outgoing.id ? live : c);
      if (trap !== "exit") frames.push({ tick: boundary, owner: outgoing, phase: "save", saved, live,
        title: `Save ${outgoing.id}`, detail: `The kernel saves the interrupted registers in ${outgoing.id}’s process record. Its next PC is ${live.pc}. Its state is now ${outgoing.state}.` });
    }
    if (woke.length) frames.push({ tick: boundary, owner: switched ? null : running, saved,
      phase: "wake", live: !switched && running ? context(running) : null,
      title: "I/O completion interrupt",
      detail: `The device signals completion. The handler makes ${woke.map(p => p.id).join(" and ")} ready again. ${switched ? "The scheduler can choose a ready process." : "The current process can finish its slice."}` });
    if (running) {
      const live = context(running);
      if (switched) {
        frames.push({ tick: boundary, phase: "dispatch", title: `Dispatch ${next}`, saved, live: null, owner: running,
          detail: `Round Robin takes ${next} from the head of the ready queue. ${waiting.length ? waiting.join(", ") + " will wait." : "No other process is ready."}` });
        frames.push({ tick, phase: "restore", saved, live: saved[tick.processes.indexOf(running)], owner: running,
          title: `Restore ${next}`, detail: `The OS loads ${next}’s saved registers. Return from trap switches to user mode at ${live.pc}.` });
      }
      if (!demonstrated) {
        frames.push({ tick, phase: "fault", owner: running, saved, live,
          title: "Restricted operation",
          detail: `${next} tries to disable the timer. User mode forbids this write. A fault transfers control to the kernel, which rejects the write and skips the attempt in this demonstration.` });
        demonstrated = true;
      }
      const arrivals = tick.processes.filter(p => p.arrival === time).map(p => p.id);
      frames.push({ tick, phase: "user", saved, owner: running, live,
        title: `${next} runs directly`,
        detail: `${arrivals.length ? arrivals.join(", ") + " arrived at this tick. " : ""}The CPU executes ${next}’s code in user mode for [${time}, ${time + 1}). The live registers advance while its saved copy stays fixed.` });
    } else {
      const done = time === ticks.length - 1;
      frames.push({ tick, phase: done ? "done" : "idle", title: done ? "All processes finished" : "CPU idle", detail: tick.decision, owner: null, live: null, saved });
    }
  }
  return frames;
}
