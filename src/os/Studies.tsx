import { Activity, lazy, Suspense } from "react";
import { StudyHeader } from "../StudyHeader";
import { useExperiment } from "./Shared";

const VirtualStudy = lazy(() => import("./VirtualStudy"));
const SchedulingStudy = lazy(() => import("./SchedulingStudy"));
const MemoryStudy = lazy(() => import("./MemoryStudy"));
const FreeSpaceStudy = lazy(() => import("./FreeSpaceStudy"));
const PageTablesStudy = lazy(() => import("./paging/Study"));

export const osStudies = [
  {
    number: "09",
    title: "Process virtualization",
    tabs: [
      { route: "virtualization", label: "CPU virtualization", component: VirtualStudy },
      { route: "scheduling", label: "CPU scheduling", component: SchedulingStudy },
    ],
  },
  {
    number: "10",
    title: "Memory virtualization",
    tabs: [
      { route: "memory", label: "Address spaces", component: MemoryStudy },
      { route: "free-space", label: "Free space", component: FreeSpaceStudy },
      { route: "page-tables", label: "Page tables", component: PageTablesStudy },
    ],
  },
] as const;

type Study = typeof osStudies[number];

export function OsStudy({ study, route }: { study: Study; route: string }) {
  const experiment = useExperiment();
  return <div className="os-study">
    <StudyHeader current={study.tabs[0].route} />
    <main>
      <header className="os-intro">
        <p className="eyebrow"><span />STUDY {study.number} / OPERATING SYSTEMS</p>
        <h1>{study.title}</h1>
      </header>
      <nav className="os-tabs" aria-label={study.title}>
        {study.tabs.map(tab =>
          <a key={tab.route} href={`#${tab.route}`} aria-current={route === tab.route ? "page" : undefined}>
            {tab.label}
          </a>
        )}
      </nav>
      {study.tabs.map(({route: key, component: Tab}) =>
        <Activity key={key} mode={route === key ? "visible" : "hidden"}>
          <Suspense fallback={<p>Loading study…</p>}>
            <Tab {...experiment} />
          </Suspense>
        </Activity>
      )}
    </main>
  </div>;
}
