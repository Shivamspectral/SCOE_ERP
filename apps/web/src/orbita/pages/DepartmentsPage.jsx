import React, { useEffect, useState } from "react";
import {
  Building2,
  Users,
  GraduationCap,
  FlaskConical,
  Award,
  Search,
  ChevronRight,
  TrendingUp,
  FileCheck,
  X,
  BookOpen,
} from "lucide-react";
import { usePortal } from "../context/PortalContext";
import { Breadcrumb } from "../components/Breadcrumb";
import { safeGet } from "../lib/api";

export function DepartmentsPage() {
  const { departments, navigate, userRole, activeProfile, scope, backendConfigured, isAuthenticated, session } = usePortal();
  const hodDepartmentId = scope?.department_id || activeProfile?.department_id || null;
  const hodDepartmentName = String(activeProfile?.dept || "").trim().toLowerCase();
  const visibleDepartments = userRole === "HOD"
    ? departments.filter((department) => hodDepartmentId
      ? department.id === hodDepartmentId
      : hodDepartmentName && (String(department.name || "").trim().toLowerCase() === hodDepartmentName || String(department.code || "").trim().toLowerCase() === hodDepartmentName))
    : departments;

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDept, setSelectedDept] = useState(null);
  const [departmentSummary, setDepartmentSummary] = useState(null);
  const [departmentSummaryLoading, setDepartmentSummaryLoading] = useState(false);
  const maxFaculty = Math.max(1, ...visibleDepartments.map((d) => Number(d.facultyCount || 0)));
  const studentBars = userRole === "HOD"
    ? (departmentSummary?.studentStrengthByClass || [])
    : visibleDepartments.map((department) => ({ label: department.code, students: department.studentCount || 0 }));
  const maxStudents = Math.max(1, ...studentBars.map((item) => Number(item.students || 0)));
  const isPrincipal = ["Principal", "Vice-Principal"].includes(userRole);
  const liveSession = Boolean(backendConfigured && isAuthenticated && session?.access_token);
  const [resultComparison, setResultComparison] = useState([]);
  const [resultsLoading, setResultsLoading] = useState(false);

  useEffect(() => {
    if (userRole !== "HOD" || !liveSession) {
      setDepartmentSummary(null);
      setDepartmentSummaryLoading(false);
      return undefined;
    }
    let cancelled = false;
    setDepartmentSummaryLoading(true);
    safeGet("/api/dashboard/summary", undefined, null)
      .then((data) => { if (!cancelled) setDepartmentSummary(data || null); })
      .catch((error) => {
        console.warn("[department] unable to load department chart data", error);
        if (!cancelled) setDepartmentSummary(null);
      })
      .finally(() => { if (!cancelled) setDepartmentSummaryLoading(false); });
    return () => { cancelled = true; };
  }, [userRole, liveSession, session?.access_token]);

  useEffect(() => {
    if (!isPrincipal || !liveSession) {
      setResultComparison([]);
      setResultsLoading(false);
      return undefined;
    }
    let cancelled = false;
    setResultsLoading(true);
    safeGet("/api/dashboard/summary", undefined, null)
      .then((data) => {
        if (!cancelled) setResultComparison(Array.isArray(data?.resultComparison) ? data.resultComparison : []);
      })
      .catch((error) => {
        console.warn("[departments] unable to load verified result comparison", error);
        if (!cancelled) setResultComparison([]);
      })
      .finally(() => { if (!cancelled) setResultsLoading(false); });
    return () => { cancelled = true; };
  }, [isPrincipal, liveSession, session?.access_token]);


  const filteredDepts = visibleDepartments.filter((d) =>
    String(d.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    String(d.code || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    String(d.hod || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6 animate-fade-in">
      <Breadcrumb
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Departments & Academic Units" },
        ]}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {userRole === "HOD" ? "Department Overview" : "Departments & Centres of Excellence"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {userRole === "HOD" ? "Your department profile, student strength and faculty strength." : "Live department directory with linked student and faculty strength."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-lg border border-border bg-card px-3.5 py-1.5 text-xs">
            <span className="text-muted-foreground">Active Departments: </span>
            <span className="font-bold text-foreground">{visibleDepartments.length}</span>
          </div>
        </div>
      </div>

{/* Search Bar */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display font-bold text-foreground">{userRole === "HOD" ? "Student Strength by Class" : "Student Strength by Department"}</h2>
          <div className="mt-4 flex h-56 items-end gap-2 overflow-x-auto">
            {departmentSummaryLoading ? <p className="m-auto text-sm text-muted-foreground">Loading student distribution…</p> : studentBars.length ? studentBars.map((item) => { const n = Number(item.students || 0); return <div key={item.label} className="flex h-full min-w-[54px] flex-1 flex-col items-center justify-end gap-2"><span className="text-[10px] font-semibold">{n.toLocaleString("en-IN")}</span><div className="flex w-full flex-1 items-end"><div className="w-full rounded-t-md bg-primary" style={{height: (n ? Math.max(4, n / maxStudents * 100) : 0) + "%"}} /></div><span className="max-w-full truncate text-[10px] text-muted-foreground" title={item.label}>{item.label}</span></div>; }) : <p className="m-auto text-sm text-muted-foreground">No class-wise student records are available yet.</p>}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display font-bold text-foreground">Faculty strength by department</h2>
          <div className="mt-4 space-y-3">
            {visibleDepartments.map((d) => { const n = Number(d.facultyCount || 0); return <div key={d.id} className="grid grid-cols-[48px_1fr_32px] items-center gap-3"><span className="text-xs text-muted-foreground">{d.code}</span><div className="h-3 rounded-full bg-muted"><div className="h-3 rounded-full bg-success" style={{width: (n / maxFaculty * 100) + "%"}} /></div><span className="text-right text-xs font-semibold">{n}</span></div>; })}
          </div>
        </div>
      </section>

      {userRole === "HOD" && (
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display font-bold text-foreground">Department Marks Trend</h2>
              <p className="text-xs text-muted-foreground">Average percentage from verified and locked assessments.</p>
            </div>
            <span className="text-xs text-muted-foreground">Assigned department · Verified records only</span>
          </div>
          {departmentSummaryLoading ? (
            <p className="mt-5 py-8 text-center text-sm text-muted-foreground">Loading department marks…</p>
          ) : departmentSummary?.marksTrend?.length ? (
            <div className="mt-5 flex h-64 items-end gap-3 overflow-x-auto px-2 pb-2">
              {departmentSummary.marksTrend.map((item) => {
                const score = Number(item.averageScore || 0);
                const height = score > 0 ? Math.max(3, score) : 0;
                return <div key={item.assessment} className="flex h-full min-w-[72px] flex-1 flex-col items-center justify-end gap-2">
                  <span className="text-[11px] font-semibold tabular-nums">{score.toFixed(1)}%</span>
                  <div className="flex w-full flex-1 items-end rounded-t-md bg-muted/50"><div className="w-full rounded-t-md bg-success" style={{ height: `${height}%` }} /></div>
                  <span className="w-full truncate text-center text-[10px] font-medium text-muted-foreground" title={item.assessment}>{item.assessment}</span>
                  <span className="text-[9px] text-muted-foreground">{item.records} records</span>
                </div>;
              })}
            </div>
          ) : (
            <p className="mt-5 rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">No verified or locked marks are available yet. The chart will populate after faculty submit marks and an academic approver verifies or locks them.</p>
          )}
        </section>
      )}

      {isPrincipal && (
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display font-bold text-foreground">Department Result Comparison</h2>
              <p className="text-xs text-muted-foreground">Average percentage from verified or locked marks records.</p>
            </div>
            <span className="text-xs text-muted-foreground">Institution-wide · Verified results only</span>
          </div>
          {resultsLoading ? (
            <p className="mt-5 py-8 text-center text-sm text-muted-foreground">Loading verified department results…</p>
          ) : !liveSession ? (
            <p className="mt-5 rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">Sign in to a live Principal session to view institutional result comparisons. Only verified institutional result records are included.</p>
          ) : resultComparison.length && resultComparison.some((item) => item.averageScore !== null && item.averageScore !== undefined) ? (
            <div className="mt-5 flex h-64 items-end gap-3 overflow-x-auto px-2 pb-2">
              {resultComparison.map((item) => {
                const score = item.averageScore == null ? 0 : Number(item.averageScore);
                const height = score > 0 ? Math.max(3, score / 100 * 100) : 0;
                return (
                  <div key={item.department} className="flex h-full min-w-[54px] flex-1 flex-col items-center justify-end gap-2">
                    <span className="text-[11px] font-semibold tabular-nums">{item.averageScore == null ? "—" : `${score.toFixed(1)}%`}</span>
                    <div className="flex w-full flex-1 items-end rounded-t-md bg-muted/50">
                      <div className="w-full rounded-t-md bg-primary" style={{ height: `${height}%` }} />
                    </div>
                    <span className="w-full truncate text-center text-[10px] font-medium text-muted-foreground" title={item.name}>{item.department}</span>
                    <span className="text-[9px] text-muted-foreground">{item.resultRecords} records</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-5 rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">No verified marks are available yet. Once faculty submit marks and an academic approver verifies or locks them, department averages will appear here.</p>
          )}
        </section>
      )}

      <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search department, HOD or branch code…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-xs outline-none focus:border-primary"
          />
        </div>
      </div>

      {/* Department Cards Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {filteredDepts.map((d) => (
          <div
            key={d.id}
            className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 shadow-sm transition-all hover:border-primary/40 hover:shadow-md"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                  {d.code}
                </span>

              </div>

              <h3 className="mt-2.5 font-display text-lg font-bold text-foreground">
                {d.name}
              </h3>
              {d.hod && <p className="text-xs text-muted-foreground">Head of Department: <span className="font-semibold text-foreground">{d.hod}</span></p>}

              {d.description && <p className="mt-3 text-xs text-muted-foreground/90 line-clamp-2 leading-relaxed">{d.description}</p>}

              {/* Stats Grid */}
              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-3 text-center text-xs">
                <div className="rounded-lg bg-muted/40 p-2">
                  <span className="block text-[11px] text-muted-foreground">Students</span>
                  <span className="font-display font-bold text-foreground">{d.studentCount ?? "—"}</span>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <span className="block text-[11px] text-muted-foreground">Faculty</span>
                  <span className="font-display font-bold text-foreground">{d.facultyCount ?? "—"}</span>
                </div>
              </div>

            </div>

            <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
              <span />
              <button
                onClick={() => setSelectedDept(d)}
                className="flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                <span>View Details</span>
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Department Details Modal */}
      {selectedDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                  {selectedDept.code}
                </span>
                <h3 className="mt-1 font-display text-xl font-bold text-foreground">
                  {selectedDept.name}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {selectedDept.hod ? `Head of Department: ${selectedDept.hod}` : "Department overview"}
                </p>
              </div>
              <button
                onClick={() => setSelectedDept(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="rounded-lg bg-muted/40 p-3 leading-relaxed text-muted-foreground">
                {selectedDept.description}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-border p-2.5 text-center"><span className="block text-muted-foreground">Active Students</span><span className="font-display text-base font-bold text-foreground">{selectedDept.studentCount ?? 0}</span></div>
                <div className="rounded-lg border border-border p-2.5 text-center"><span className="block text-muted-foreground">Faculty</span><span className="font-display text-base font-bold text-foreground">{selectedDept.facultyCount ?? 0}</span></div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  onClick={() => {
                    setSelectedDept(null);
                    navigate("/faculty");
                  }}
                  className="rounded-lg border border-border px-3.5 py-1.5 font-semibold text-foreground hover:bg-muted"
                >
                  View Faculty
                </button>
                <button
                  onClick={() => {
                    setSelectedDept(null);
                    navigate("/students");
                  }}
                  className="rounded-lg bg-primary px-3.5 py-1.5 font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  View Students
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
