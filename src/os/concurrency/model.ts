export const processes = [
  { id: "P1", name: "Shared counter", roles: ["Main", "Worker A", "Worker B"] },
  { id: "P2", name: "File writer", roles: ["Main", "Writer A", "Writer B", "Writer C"] },
  { id: "P3", name: "Bounded buffer", roles: ["Main", "Producer", "Consumer A", "Consumer B"] },
] as const;

export type Pid = typeof processes[number]["id"];
export type CoreCount = 1 | 4;
export const names = ["Main", "T1", "T2", "T3"] as const;
export const quantum = 4;
export const ioDelay = 6;
export const threshold = 10;
export const counterGoal = 100;
type State = "New" | "Ready" | "Mutex wait" | "I/O wait" | "CV wait" | "Reacquire" | "Joining" | "Exited" | "Joined";
type Action = "create" | "join" | "lock" | "unlock" | "merge" | "increment" | "write" | "complete" |
  "prepare" | "wait" | "put" | "signal" | "resume" | "take" | "exit";
type Task = {
  pid: Pid; tid: number; state: State; pc: number; local: number; wake: number;
  slice: number; resume: "lock" | "wait" | "join" | null;
};
type Process = {
  threads: Task[]; owner: number | null; nextJoin: number; created: number;
  mutexQueue: number[]; notEmpty: number[]; notFull: number[];
};
export type Event = {
  pid: Pid; tid: number; action: Action; child: number; call: string; detail: string;
};
type System = {
  spaces: Record<Pid, Process>; counter: number; file: string;
  pending: string; buffer: string; consumed: string;
};
export type Snapshot = System & {
  tick: number; cores: (Event | null)[]; ready: number; blocked: number;
};

// Programs are identical for both core counts. Each entry takes one CPU tick.
const count: Action[] = [];
for (let i = 1; i <= counterGoal / 2; i++) {
  count.push("increment");
  if (i % threshold === 0) count.push("lock", "merge", "unlock");
}
const produce: Action[] = ["prepare", "prepare", "prepare", "prepare", "lock", "put", "signal", "unlock"];
const worker: Record<Pid, Action[]> = {
  P1: [...count, "exit"],
  P2: ["lock", "write", "complete", "unlock", "exit"],
  P3: ["lock", "take", "signal", "unlock", "exit"],
};
const producer: Action[] = [...produce, ...produce, "exit"];

function newProcess({ id, roles }: typeof processes[number]): Process {
  return {
    threads: roles.map((_, tid) => ({
      pid: id, tid, state: tid ? "New" : "Ready", pc: 0, local: 0, wake: 0, slice: 0, resume: null,
    })),
    owner: null, nextJoin: 1, created: 0, mutexQueue: [], notEmpty: [], notFull: [],
  };
}

export function simulate(coreCount: CoreCount) {
  const system: System = {
    spaces: { P1: newProcess(processes[0]), P2: newProcess(processes[1]), P3: newProcess(processes[2]) },
    counter: 0, file: "", pending: "", buffer: "", consumed: "",
  };
  const threads = Object.values(system.spaces).flatMap(p => p.threads);
  const queue = threads.filter(t => t.state === "Ready");
  const running = Array<Task | null>(coreCount).fill(null);
  const clock: Snapshot[] = [];
  function ready(task: Task) {
    task.state = "Ready";
    queue.push(task);
  }
  function release(p: Process) {
    p.owner = null;
    // Keep the first waiter at the head until it runs to prevent lock stealing.
    if (p.mutexQueue.length) ready(p.threads[p.mutexQueue[0]]);
  }

  while (threads.some(t => t.tid === 0 && t.state !== "Exited")) {
    const tick = clock.length + 1;
    for (const t of threads) {
      if (t.state === "I/O wait" && t.wake === tick) {
        system.file += system.pending;
        system.pending = "";
        ready(t);
      }
    }
    // Pick every core before executing. A creation or wakeup during this tick
    // becomes eligible next tick. Core order breaks simultaneous lock ties.
    for (let core = 0; core < coreCount; core++) running[core] ??= queue.shift() ?? null;
    const waiting = queue.length;
    const blocked = threads.filter(t => !["Ready", "New", "Exited", "Joined"].includes(t.state)).length;
    if (running.every(t => !t) && !threads.some(t => t.state === "I/O wait")) throw new Error("No runnable thread");
    const cores = running.map((task): Event | null => {
      if (!task) return null;
      const { pid, tid } = task;
      const p = system.spaces[pid];
      const self = names[tid];
      let action: Action = tid === 0
        ? p.created < p.threads.length - 1 ? "create" : p.nextJoin < p.threads.length ? "join" : "exit"
        : task.resume === "wait" ? "resume" : (pid === "P3" && tid === 1 ? producer : worker[pid])[task.pc];
      let child = 0;
      let call = "";
      let detail = "";
      switch (action) {
        case "create":
          call = "pthread_create(...)";
          child = ++p.created;
          ready(p.threads[child]);
          detail = `T${child} has its own stack and registers. It shares ${pid}’s code, globals and heap.`;
          break;
        case "join":
          child = p.nextJoin;
          call = task.resume ? "pthread_join(...) returns" : "pthread_join(...)";
          if (p.threads[child].state === "Exited") {
            p.threads[child].state = "Joined";
            task.resume = null;
            p.nextJoin++;
            detail = `Main collects T${child}’s result. Its stack can now be reused.`;
          } else {
            task.state = "Joining";
            task.resume = "join";
            detail = `Main sleeps until T${child} exits. Other threads can still run.`;
          }
          break;
        case "lock":
        case "resume":
          if (p.owner !== null || (p.mutexQueue.length && p.mutexQueue[0] !== tid)) {
            p.mutexQueue.push(tid);
            task.state = "Mutex wait";
            task.resume = "lock";
            call = "pthread_mutex_lock(...)";
            detail = p.owner === null ? `${self} queues behind another mutex waiter.`
              : `${names[p.owner]} holds the ${pid} mutex. ${self} blocks until it can enter the critical section.`;
          } else {
            if (p.mutexQueue.length) p.mutexQueue.shift();
            p.owner = tid;
            call = task.resume === "wait" ? "pthread_cond_wait(...) returns"
              : task.resume ? "pthread_mutex_lock(...) returns" : "pthread_mutex_lock(...)";
            detail = action === "resume" ? `${self} reacquires the mutex and will check the slot again.`
              : pid === "P1" ? `${self} reached S = ${threshold} and locks the global counter to add its local count.`
              : `${self} acquires the ${pid} mutex. Other threads in ${pid} must wait to take this lock.`;
            task.resume = null;
          }
          break;
        case "unlock":
          release(p);
          call = "pthread_mutex_unlock(...)";
          detail = p.mutexQueue.length ? `${self} releases the mutex. T${p.mutexQueue[0]} can now acquire it.`
            : `${self} leaves the critical section. The mutex is free.`;
          break;
        case "increment":
          task.local++;
          call = `${self} local = ${task.local}`;
          detail = task.local === threshold
            ? `${self} reaches S = ${threshold}. It must acquire the mutex before updating the global counter.`
            : `${self} increments its own counter from ${task.local - 1} to ${task.local} without taking the mutex.`;
          break;
        case "merge":
          call = `Global = ${system.counter} + ${task.local}`;
          system.counter += task.local;
          task.local = 0;
          detail = `${self} adds its local count to the global counter, now ${system.counter}, and resets its own counter to 0.`;
          break;
        case "write":
          call = "write(...)";
          system.pending = "ABC"[tid - 1];
          task.state = "I/O wait";
          task.wake = tick + ioDelay + 1;
          detail = `Appending ${system.pending} blocks ${self} for ${ioDelay} ticks. The file mutex stays locked.`;
          break;
        case "complete":
          call = "write(...) returns";
          detail = `${self} resumes after I/O. The file now contains “${system.file}”.`;
          break;
        case "prepare":
          call = "Prepare item";
          detail = "The producer prepares an item outside the critical section. Consumers can check the slot.";
          break;
        case "put":
        case "take": {
          const putting = action === "put";
          if (putting === Boolean(system.buffer)) {
            action = "wait";
            call = "pthread_cond_wait(...)";
            task.state = "CV wait";
            task.resume = "wait";
            (putting ? p.notFull : p.notEmpty).push(tid);
            release(p);
            detail = `The slot is ${putting ? "full" : "empty"}. Waiting on ${putting ? "not_full" : "not_empty"} atomically releases the mutex and puts ${self} to sleep.`;
          } else if (putting) {
            call = "Fill slot";
            system.buffer = system.consumed ? "B" : "A";
            detail = `The producer puts ${system.buffer} in the empty slot while holding the buffer mutex.`;
          } else {
            call = "Empty slot";
            detail = `${self} takes ${system.buffer} from the shared slot. The buffer is empty again.`;
            system.consumed += system.buffer;
            system.buffer = "";
          }
          break;
        }
        case "signal": {
          call = "pthread_cond_signal(...)";
          const condition = tid === 1 ? "not_empty" : "not_full";
          const next = (tid === 1 ? p.notEmpty : p.notFull).shift();
          if (next !== undefined) {
            p.threads[next].state = "Reacquire";
            p.mutexQueue.push(next);
            detail = `T${next} wakes on ${condition}. It still needs the mutex held by ${self}.`;
          } else detail = `No thread is waiting on ${condition}. The signal is not stored.`;
          break;
        }
        case "exit":
          task.state = "Exited";
          call = tid ? "pthread_exit(...)" : "Return from main";
          if (p.threads[0].state === "Joining" && p.nextJoin === tid) ready(p.threads[0]);
          detail = tid ? `${self} has finished. Main can now join it.` : `All workers are joined. ${pid} releases its address space.`;
          break;
      }
      if (!task.resume && action !== "resume") task.pc++;
      return { pid, tid, action, child, call, detail };
    });
    running.forEach((t, i) => {
      if (!t) return;
      if (t.state !== "Ready" || queue.includes(t) || ++t.slice === quantum) {
        if (t.state === "Ready" && !queue.includes(t)) queue.push(t);
        t.slice = 0;
        running[i] = null;
      }
    });
    clock.push({ ...structuredClone(system), tick, cores, ready: waiting, blocked });
  }
  const busy = clock.reduce((sum, f) => sum + f.cores.filter(Boolean).length, 0);
  return {
    clock, coreCount, busy, utilization: busy / (clock.length * coreCount),
    ready: clock.reduce((sum, f) => sum + f.ready, 0),
    blocked: clock.reduce((sum, f) => sum + f.blocked, 0),
  };
}
