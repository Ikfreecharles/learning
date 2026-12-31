export type Problem = "atomicity" | "order" | "deadlock";
type Thread = "T1" | "T2";
type Mutex = "A" | "B";
type Operation = "lock" | "unlock" | "load" | "add" | "store" | "use" | "init" | "wait" | "signal" | "resume";
type Step = [Thread, Operation, Mutex?];

export const examples: Record<Problem, {
  name: string; goal: string; bug: string; fix: string; broken: Step[]; repaired: Step[];
}> = {
  atomicity: {
    name: "Atomicity violation",
    goal: "T1 and T2 each increment the same counter once. The result should be 2.",
    bug: "Separate reads and writes",
    fix: "Lock the entire update",
    broken: [
      ["T1", "load"], ["T2", "load"], ["T1", "add"], ["T2", "add"],
      ["T1", "store"], ["T2", "store"],
    ],
    repaired: [
      ["T1", "lock"], ["T2", "lock"], ["T1", "load"], ["T1", "add"], ["T1", "store"],
      ["T1", "unlock"], ["T2", "lock"], ["T2", "load"], ["T2", "add"], ["T2", "store"], ["T2", "unlock"],
    ],
  },
  order: {
    name: "Order violation",
    goal: "T1 must initialize the value before T2 uses it. Both versions use a mutex.",
    bug: "Read without checking readiness",
    fix: "Wait for the ready condition",
    broken: [
      ["T2", "lock"], ["T2", "use"], ["T2", "unlock"], ["T1", "lock"], ["T1", "init"], ["T1", "unlock"],
    ],
    repaired: [
      ["T2", "lock"], ["T2", "wait"], ["T1", "lock"], ["T1", "init"], ["T1", "signal"],
      ["T1", "unlock"], ["T2", "resume"], ["T2", "use"], ["T2", "unlock"],
    ],
  },
  deadlock: {
    name: "Deadlock",
    goal: "Both threads need mutexes A and B together, then must release both.",
    bug: "Opposite lock orders",
    fix: "Both lock A before B",
    broken: [["T1", "lock", "A"], ["T2", "lock", "B"], ["T1", "lock", "B"], ["T2", "lock", "A"]],
    repaired: [
      ["T1", "lock", "A"], ["T2", "lock", "A"], ["T1", "lock", "B"], ["T1", "unlock", "B"],
      ["T1", "unlock", "A"], ["T2", "lock", "A"], ["T2", "lock", "B"], ["T2", "unlock", "B"], ["T2", "unlock", "A"],
    ],
  },
};

export function replay(problem: Problem, fixed: boolean) {
  const example = examples[problem];
  const steps = fixed ? example.repaired : example.broken;
  const owners: Record<Mutex, Thread | null> = { A: null, B: null };
  const waiting: Record<Thread, Mutex | "CV" | null> = { T1: null, T2: null };
  const local: Record<Thread, number | null> = { T1: null, T2: null };
  const state = { owners, waiting, local, counter: 0, ready: false, used: false, failure: "" };
  return steps.map(([thread, op, lock = "A"], index) => {
    const other = thread === "T1" ? "T2" : "T1";
    const mutex = problem === "deadlock" ? lock : "the mutex";
    let label = "", call = "", detail = "";
    switch (op) {
      case "lock": {
        const owner = owners[lock];
        call = "pthread_mutex_lock(...)";
        if (owner) {
          waiting[thread] = lock;
          label = "Block";
          detail = `${thread} blocks on ${mutex}, held by ${owner}.`;
          const needed = waiting[owner];
          if (needed && needed !== "CV" && owners[needed] === thread) {
            state.failure = "Deadlock";
            detail = "T1 needs B from T2. T2 needs A from T1. Neither can reach its unlock.";
          }
        } else {
          if (waiting[thread]) call += " returns";
          owners[lock] = thread;
          waiting[thread] = null;
          label = problem === "deadlock" ? "Get " + lock : "Lock";
          detail = `${thread} takes ${mutex}.`;
          if (problem === "deadlock" && lock === "B") detail += " It now holds both locks and can finish its work.";
        }
        break;
      }
      case "unlock":
        label = problem === "deadlock" ? "Free " + lock : "Unlock";
        call = "pthread_mutex_unlock(...)";
        owners[lock] = null;
        detail = `${thread} releases ${mutex}.`;
        if (waiting[other] === lock) detail += ` ${other} can now acquire it.`;
        break;
      case "load":
        label = "Load";
        call = "Load counter";
        local[thread] = state.counter;
        detail = `${thread} copies ${state.counter} into its private register.`;
        if (local[other] === state.counter && !fixed) detail += " Both threads now have the same starting value.";
        break;
      case "add":
        label = "+1";
        call = "Increment local copy";
        local[thread] = local[thread]! + 1;
        detail = `${thread} adds one locally. The shared counter is still ${state.counter}.`;
        break;
      case "store":
        label = "Store";
        call = "Store counter";
        if (local[thread] === state.counter) state.failure = "Lost update";
        state.counter = local[thread]!;
        detail = state.failure ? "T2 writes 1 over T1’s 1. Two increments produced just one change."
          : `${thread} writes ${state.counter} to the shared counter.`;
        break;
      case "wait":
        label = "Wait";
        call = "pthread_cond_wait(...)";
        owners.A = null;
        waiting.T2 = "CV";
        detail = "Ready is false. T2 atomically releases the mutex and sleeps on the condition variable.";
        break;
      case "init":
        label = "Init";
        call = "Initialize shared value";
        state.ready = true;
        detail = "T1 writes 42 and sets ready to true." + (state.failure ? " T2 has already read the empty slot." : "");
        break;
      case "signal":
        label = "Signal";
        call = "pthread_cond_signal(...)";
        waiting.T2 = "A";
        detail = "T2 wakes but must reacquire the mutex. T1 still holds it.";
        break;
      case "resume":
        label = "Relock";
        call = "pthread_cond_wait(...) returns";
        waiting.T2 = null;
        owners.A = "T2";
        detail = "T2 reacquires the mutex and checks ready again. It is now true.";
        break;
      case "use":
        label = "Read";
        call = "Use shared value";
        state.used = true;
        if (!state.ready) state.failure = "Read before initialization";
        local.T2 = state.ready ? 42 : null;
        detail = state.ready ? "T2 reads the initialized value, 42." : "T2 reads the empty slot. The mutex allowed T2 to run first.";
        break;
    }
    const blocked = (["T1", "T2"] as const).filter(t => {
      const resource = waiting[t];
      return resource === "CV" || (resource && owners[resource] !== null);
    });
    return { ...structuredClone(state), step: index + 1, thread, op, lock, label, call, detail, blocked };
  });
}
export type ProblemFrame = ReturnType<typeof replay>[number];
