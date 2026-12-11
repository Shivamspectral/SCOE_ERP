import React, { useEffect, useState } from "react";
import { Activity, BookOpen, CalendarDays, Download, FileSpreadsheet, GraduationCap, RefreshCw, Users } from "lucide-react";
import { usePortal } from "../context/PortalContext";
import { reportsApi } from "../lib/api";
import { Breadcrumb } from "../components/Breadcrumb";

const GROUPS = [
  { title: "Department strength", items: [
    ["activeStudents", "Active students", Users, "count"],
    ["activeFaculty", "Active faculty", Users, "count"],
    ["activeClasses", "Active classes", BookOpen, "count"],
    ["activeSubjects", "Active subjects", BookOpen, "count"],
  ]},
  { title: "Academic & assessment", items: [
    ["averageVerifiedMarksPercent", "Average verified marks", GraduationCap, "percent"],
    ["verifiedMarksRecords", "Verified mark records", FileSpreadsheet, "count"],
    ["assignments", "Assignment records", FileSpreadsheet, "count"],
    ["examinationSessions", "Examination sessions", CalendarDays, "count"],
  ]},
  { title: "Attendance & mentoring", items: [
    ["attendanceRatePercent", "Attendance rate", Activity, "percent"],
    ["attendanceSessions", "Reviewed attendance sessions", CalendarDays, "count"],
    ["attendanceRecords", "Attendance records", Activity, "count"],
    ["activeMentorAssignments", "Active mentor assignments", Users, "count"],
    ["openMentoringFollowUps", "Open mentoring follow-ups", Activity, "count"],
  ]},
  { title: "Outcome-based education", items: [
    ["activeCourseOutcomes", "Active course outcomes", BookOpen, "count"],
    ["activeProgramOutcomes", "Active programme outcomes", GraduationCap, "count"],
  ]},
];

function displayValue(value, type) {
  if (value === null || value === undefined) return "—";
  return type === "percent" ? value + "%" : Number(value).toLocaleString("en-IN");
}

export function DepartmentReportsPage() {
  const { userRole, backendConfigured, isAuthenticated, session, isDemoPreview } = usePortal();
  const liveMode = Boolean(backendConfigured && isAuthenticated && session?.access_token && !isDemoPreview);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadReport = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await reportsApi.department({ from: from || undefined, to: to || undefined });
      setReport(result);
    } catch (err) {
      setError(err?.message || "Unable to generate the department report.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!liveMode || userRole !== "HOD") return undefined;
    let cancelled = false;
    setLoading(true);
    setError("");
    reportsApi.department({}).then((result) => {
      if (!cancelled) setReport(result);
    }).catch((err) => {
      if (!cancelled) setError(err?.message || "Unable to generate the department report.");
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [liveMode, userRole, session?.access_token]);

  const exportCsv = () => {
    if (!report) return;
    const rows = [
      ["Department", report.department?.name || ""],
      ["Department code", report.department?.code || ""],
      ["Generated at", report.generatedAt || ""],
      ["From", report.filters?.from || "All available dates"],
      ["To", report.filters?.to || "Latest"],
      [],
      ["Metric", "Value"],
      ...GROUPS.flatMap((group) => group.items.map(([key, label]) => [label, report.metrics?.[key] ?? "Not available"])),
      [],
      ["Month", "Attendance rate (%)"],
      ...(report.attendanceTrend || []).map((item) => [item.month, item.attendanceRate]),
    ];
    const csv = rows.map((row) => row.map((value) => '"' + String(value ?? "").replace(/"/g, '""') + '"').join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "department-" + String(report.department?.code || "report").toLowerCase() + "-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  if (userRole !== "HOD") {
    return <section className="rounded-xl border border-border bg-card p-6"><h1 className="font-display text-xl font-bold">Department Reports</h1><p className="mt-2 text-sm text-muted-foreground">This report workspace is available to the assigned Head of Department.</p></section>;
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <Breadcrumb items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Department Management", href: "/department" }, { label: "Department Reports" }]} />
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Department intelligence</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Department Reports</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">A consolidated view of student strength, faculty, attendance, academic performance, examinations and outcome mapping for your assigned department.</p>
          {report?.department && <p className="mt-2 text-sm font-semibold text-primary">{report.department.name} · {report.department.code}</p>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs font-medium text-muted-foreground"><span>From</span><input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} className="rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-foreground" /></label>
          <label className="grid gap-1 text-xs font-medium text-muted-foreground"><span>To</span><input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-foreground" /></label>
          <button onClick={loadReport} disabled={!liveMode || loading} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"><RefreshCw className={"size-4 " + (loading ? "animate-spin" : "")} /> Apply</button>
          <button onClick={exportCsv} disabled={!report || loading} className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50"><Download className="size-4" /> Export CSV</button>
        </div>
      </div>

      {!liveMode && <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">Connect an authenticated live HOD session to generate this report. Sample figures are not shown as institutional data.</div>}
      {loading && <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Generating department report from live records…</div>}
      {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</div>}

      {report && !loading && (
        <>
          {GROUPS.map((group) => (
            <section key={group.title} className="space-y-3">
              <h2 className="font-display text-base font-bold text-foreground">{group.title}</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {group.items.map(([key, label, Icon, type]) => (
                  <article key={key} className="rounded-xl border border-border bg-card p-4 shadow-sm">
                    <div className="flex items-center justify-between"><span className="text-xs font-medium text-muted-foreground">{label}</span><span className="rounded-lg bg-primary/10 p-2 text-primary"><Icon className="size-4" /></span></div>
                    <p className="mt-3 font-display text-2xl font-bold tabular-nums text-foreground">{displayValue(report.metrics?.[key], type)}</p>
                  </article>
                ))}
              </div>
            </section>
          ))}
          <section className="rounded-xl border border-border bg-card p-5">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-display font-bold text-foreground">Monthly attendance trend</h2><p className="text-xs text-muted-foreground">Present and late records as a share of all recorded attendance.</p></div><span className="text-xs text-muted-foreground">Last {report.attendanceTrend?.length || 0} months</span></div>
            {report.attendanceTrend?.length ? <div className="mt-5 space-y-3">{report.attendanceTrend.map((item) => <div key={item.month} className="grid grid-cols-[76px_1fr_48px] items-center gap-3"><span className="text-xs text-muted-foreground">{new Date(item.month + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "2-digit" })}</span><div className="h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: Math.min(100, Math.max(0, item.attendanceRate)) + "%" }} /></div><span className="text-right text-xs font-semibold tabular-nums text-foreground">{item.attendanceRate}%</span></div>)}</div> : <p className="mt-5 rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">No reviewed attendance records are available for this period.</p>}
          </section>
          <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between"><span>Generated {new Date(report.generatedAt).toLocaleString("en-IN")}</span><span>Assigned-department scope · Read-only report</span></div>
        </>
      )}
    </div>
  );
}
