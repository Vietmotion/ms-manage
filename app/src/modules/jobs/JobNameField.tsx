import { jobDisplayId, jobPhases, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { NameSuggestions } from "./NameSuggestions";

export function JobNameField({ label, jobs, current, busy, onPick, customerLabel }: {
  label: string;
  jobs: JobRecord[];
  current?: JobRecord;
  busy: boolean;
  customerLabel: (job: JobRecord) => string;
  onPick: (job: JobRecord) => void;
}) {
  return <NameSuggestions name="name" label={label} initial={current?.name} currentId={current?.id} busy={busy} pickLabel="Dùng job có sẵn"
    candidates={jobs.map((job) => ({
      id: job.id,
      name: job.name,
      context: [jobDisplayId(job), customerLabel(job), job.receivedDate?.slice(0, 10),
        job.phase ? jobPhases[job.phase] : job.status === "archived" ? "Đã lưu trữ" : null].filter(Boolean).join(" · "),
    }))}
    onPick={(id) => {
      const job = jobs.find((item) => item.id === id);
      if (job) onPick(job);
    }} />;
}
