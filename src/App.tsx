import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
import { PipelineStudy } from "./pipeline/PipelineStudy";
import { Page } from "./Page";
import { OsStudy, osStudies } from "./os/Studies";

const PipelinedStudy = lazy(() =>
  import("./pipelined/Study").then((m) => ({ default: m.PipelinedStudy })),
);
const RiscvStudy = lazy(() =>
  import("./riscv/RiscvStudy").then((m) => ({ default: m.RiscvStudy })),
);
const FetchStudy = lazy(() =>
  import("./fetch/Study").then((m) => ({ default: m.FetchStudy })),
);
const FloatingStudy = lazy(() => import("./floating/Study"));
const AluStudy = lazy(() => import("./alu/Study"));

const RegisterStudy = lazy(() => import("./registers/Study"));
const Alu32Study = lazy(() => import("./alu32/Study"));
const ConcurrencyStudy = lazy(() => import("./os/concurrency/Study"));
const PersistenceStudy = lazy(() => import("./os/persistence/Study"));

const studies = {
  persistence: { title: "Persistence", component: PersistenceStudy },
  concurrency: { title: "Concurrency", component: ConcurrencyStudy },
  registers: { title: "Inside a register file", component: RegisterStudy },
  alu32: { title: "Inside a 32-bit ALU", component: Alu32Study },
  alu: { title: "Inside a 1-bit ALU", component: AluStudy },
  floating: { title: "Floating-point representation and arithmetic", component: FloatingStudy },
  fetch: { title: "From the PC to the instruction", component: FetchStudy },
  riscv: {
    title: "A simplified single-cycle RISC-V datapath",
    component: RiscvStudy,
  },
  pipeline: { title: "Five instructions in flight", component: PipelineStudy },
  pipelined: {
    title: "A simplified five-stage, single-issue RISC-V pipeline",
    component: PipelinedStudy,
  },
};

function subscribe(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

export function App() {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "#riscv",
  );
  const route = hash.slice(1);
  const group = osStudies.find(entry => entry.tabs.some(tab => tab.route === route));
  const study = Object.hasOwn(studies, route)
    ? studies[route as keyof typeof studies]
    : studies.riscv;
  const Study = study.component;
  const title = group?.title ?? study.title;
  useEffect(() => {
    document.title = title + " — Anatomy";
  }, [title]);
  return (
    <Page>
      <Suspense fallback={<p>Loading study…</p>}>
        {group ? <OsStudy study={group} route={route} /> : <Study />}
      </Suspense>
    </Page>
  );
}
