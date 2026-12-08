import React, { useState } from "react";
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

export function DepartmentsPage() {
  const { departments, navigate } = usePortal();

  const [searchQuery, setSearchQuery] = useState("");
  const maxStudents = Math.max(1, ...departments.map((d) => Number(d.studentCount || 0)));
  const maxFaculty = Math.max(1, ...departments.map((d) => Number(d.facultyCount || 0)));
  const [selectedDept, setSelectedDept] = useState(null);

  const filteredDepts = departments.filter((d) =>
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
            Departments & Centres of Excellence
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Institutional overview of engineering branches, faculty strength, student strength, and research labs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-lg border border-border bg-card px-3.5 py-1.5 text-xs">
            <span className="text-muted-foreground">Active Departments: </span>
            <span className="font-bold text-foreground">{departments.length}</span>
          </div>
        </div>
      </div>

{/* Search Bar */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display font-bold text-foreground">Student strength by department</h2>
          <div className="mt-4 flex h-56 items-end gap-2 overflow-x-auto">
            {departments.map((d) => { const n = Number(d.studentCount || 0); return <div key={d.id} className="flex h-full min-w-[44px] flex-1 flex-col items-center justify-end gap-2"><span className="text-[10px] font-semibold">{n.toLocaleString("en-IN")}</span><div className="flex w-full flex-1 items-end"><div className="w-full rounded-t-md bg-primary" style={{height: (n ? Math.max(4, n / maxStudents * 100) : 0) + "%"}} /></div><span className="text-[10px] text-muted-foreground">{d.code}</span></div>; })}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display font-bold text-foreground">Faculty strength by department</h2>
          <div className="mt-4 space-y-3">
            {departments.map((d) => { const n = Number(d.facultyCount || 0); return <div key={d.id} className="grid grid-cols-[48px_1fr_32px] items-center gap-3"><span className="text-xs text-muted-foreground">{d.code}</span><div className="h-3 rounded-full bg-muted"><div className="h-3 rounded-full bg-success" style={{width: (n / maxFaculty * 100) + "%"}} /></div><span className="text-right text-xs font-semibold">{n}</span></div>; })}
          </div>
        </div>
      </section>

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

              <p className="mt-3 text-xs text-muted-foreground/90 line-clamp-2 leading-relaxed">
                {d.description || "Description not recorded"}
              </p>

              {/* Stats Grid */}
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center text-xs">
                <div className="rounded-lg bg-muted/40 p-2">
                  <span className="block text-[11px] text-muted-foreground">Students</span>
                  <span className="font-display font-bold text-foreground">{d.studentCount ?? "—"}</span>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <span className="block text-[11px] text-muted-foreground">Faculty</span>
                  <span className="font-display font-bold text-foreground">{d.facultyCount ?? "—"}</span>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <span className="block text-[11px] text-muted-foreground">Staff</span>
                  <span className="font-display font-bold text-foreground">{d.staffCount ?? 0}</span>
                </div>
              </div>

            </div>

            <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
              <span className="text-[11px] font-medium text-primary">
                {d.accreditation || "Not recorded"}
              </span>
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

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-border p-2.5 text-center">
                  <span className="block text-muted-foreground">Approved Intake</span>
                  <span className="font-display text-base font-bold text-foreground">
                    {selectedDept.intake == null ? "—" : selectedDept.intake + " / yr"}
                  </span>
                </div>
                <div className="rounded-lg border border-border p-2.5 text-center">
                  <span className="block text-muted-foreground">Active Strength</span>
                  <span className="font-display text-base font-bold text-foreground">
                    {selectedDept.studentCount ?? "—"}
                  </span>
                </div>
                <div className="rounded-lg border border-border p-2.5 text-center">
                  <span className="block text-muted-foreground">Teaching Faculty</span>
                  <span className="font-display text-base font-bold text-foreground">
                    {selectedDept.facultyCount ?? "—"}
                  </span>
                </div>
                <div className="rounded-lg border border-border p-2.5 text-center">
                  <span className="block text-muted-foreground">Dedicated Labs</span>
                  <span className="font-display text-base font-bold text-foreground">
                    {selectedDept.labsCount ?? "—"}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-border p-3 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-medium text-foreground">Accreditation Status</span>
                  <span className="rounded-full bg-success/15 px-2.5 py-0.5 font-semibold text-success">
                    {selectedDept.accreditation || "Not recorded"}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="font-medium text-foreground">Average Term Attendance</span>
                  <span className="font-semibold text-foreground">
                    {selectedDept.avgAttendance == null ? "—" : selectedDept.avgAttendance + "%"}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="font-medium text-foreground">Overall Placement Track</span>
                  <span className="font-semibold text-foreground">
                    {selectedDept.avgPlacement == null ? "—" : selectedDept.avgPlacement + "%"}
                  </span>
                </div>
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
