import React, { useState } from "react";
import {
  Users,
  Search,
  Mail,
  MapPin,
  BookOpen,
  Award,
  ChevronRight,
  X,
} from "lucide-react";
import { usePortal } from "../context/PortalContext";
import { Breadcrumb } from "../components/Breadcrumb";

const departmentAbbreviation = (faculty) => {
  const code = String(faculty?.department?.code || "").trim().toUpperCase();
  if (code) return code === "COMP" ? "COM" : code;
  const name = String(faculty?.dept || faculty?.department?.name || "").trim().toLowerCase();
  if (name.includes("artificial intelligence") && name.includes("machine learning")) return "AIML";
  if (name.includes("artificial intelligence") && name.includes("data science")) return "AIDS";
  if (name.includes("computer engineering")) return "COM";
  if (name.includes("civil")) return "CIVIL";
  if (name.includes("electronics") && (name.includes("telecommunication") || name.includes("telecommunications"))) return "ENTC";
  if (name.includes("electronics") && (name.includes("computer") || name.includes("communication"))) return "ECE";
  if (name.includes("cyber")) return "CYBER";
  if (name.includes("electrical")) return "ELEC";
  if (name.includes("mechanical")) return "MECH";
  if (name.includes("information technology")) return "IT";
  if (name.includes("internet of things")) return "IOT";
  if (name.includes("first year")) return "FE";
  return name ? name.toUpperCase() : "Unassigned";
};

export function FacultyListPage() {
  const { facultyList, departments, toast, backendConfigured, isAuthenticated, session, userRole, activeProfile } = usePortal();
  const liveSession = Boolean(backendConfigured && isAuthenticated && session?.access_token);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDept, setSelectedDept] = useState("All");
  const hodDepartmentName = String(activeProfile?.dept || "").trim().toLowerCase();
  const departmentScopedFaculty = userRole === "HOD"
    ? facultyList.filter((faculty) => hodDepartmentName && String(faculty.dept || faculty.department?.name || "").trim().toLowerCase() === hodDepartmentName)
    : facultyList;
  const [selectedFaculty, setSelectedFaculty] = useState(null);
  const filteredFaculty = departmentScopedFaculty.filter((f) => {
    const matchesSearch =
      String(f.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(f.subject || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(f.email || "").toLowerCase().includes(searchQuery.toLowerCase());

    const matchesDept =
      selectedDept === "All" || f.dept === selectedDept;

    return matchesSearch && matchesDept;
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <Breadcrumb
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Faculty Directory & Workload" },
        ]}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Faculty Directory & Academic Workload
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-lg border border-border bg-card px-3.5 py-1.5 text-xs">
            <span className="text-muted-foreground">{userRole === "HOD" ? "Department Faculty: " : "Total Faculty: "}</span>
            <span className="font-bold text-foreground">{departmentScopedFaculty.length}</span>
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search faculty name, subject or email…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-xs outline-none focus:border-primary"
          />
        </div>

        {userRole !== "HOD" && <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Department:</span>
          <select
            value={selectedDept}
            onChange={(e) => setSelectedDept(e.target.value)}
            className="h-9 rounded-lg border border-input bg-card px-2.5 text-xs outline-none focus:border-primary"
          >
            <option value="All">All Departments</option>
            {departments.filter((department) => department.code !== "ELEC").map((department) => <option key={department.id || department.code} value={department.name}>{department.code === "COMP" ? "COM" : department.code}</option>)}
          </select>
        </div>}
      </div>

      {/* Faculty Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredFaculty.map((f) => (
          <div
            key={f.id}
            className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 shadow-sm transition-all hover:border-primary/40 hover:shadow-md"
          >
            <div>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="size-11 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-sm">
                    {f.name.split(" ").map((n) => n[0]).join("")}
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-foreground">
                      {f.name}
                    </h3>
                    <p className="text-xs text-muted-foreground font-medium">
                      {f.designation}
                    </p>
                  </div>
                </div>

                <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground">
                  {departmentAbbreviation(f)}
                </span>
              </div>

              <div className="mt-4 space-y-2 text-xs text-muted-foreground">
                <p className="flex items-center gap-2">
                  <Users className="size-3.5 text-primary shrink-0" />
                  <span className="font-medium text-foreground">{f.designation || "Faculty"} · {departmentAbbreviation(f)}</span>
                </p>
                <p className="flex items-center gap-2">
                  <Mail className="size-3.5 text-muted-foreground/70 shrink-0" />
                  <span>{f.email}</span>
                </p>
                <p className="flex items-center gap-2">
                  <MapPin className="size-3.5 text-muted-foreground/70 shrink-0" />
                  <span>{f.phone || "Phone not recorded"}</span>
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center gap-2 border-t border-border pt-3">
              <button
                onClick={() => setSelectedFaculty(f)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-muted px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted/80 transition-colors"
              >
                <span>View Workload</span>
              </button>

            </div>
          </div>
        ))}
      </div>

      {/* Workload Modal */}
      {selectedFaculty && !messageModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-foreground">
                  {selectedFaculty.name}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {selectedFaculty.designation} · {departmentAbbreviation(selectedFaculty)}
                </p>
              </div>
              <button
                onClick={() => setSelectedFaculty(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-muted/40 p-2.5">
                  <span className="block text-muted-foreground">Theory Load</span>
                  <span className="font-display text-base font-bold text-foreground">
                    Not recorded
                  </span>
                </div>
                <div className="rounded-lg bg-muted/40 p-2.5">
                  <span className="block text-muted-foreground">Lab Load</span>
                  <span className="font-display text-base font-bold text-foreground">
                    Not recorded
                  </span>
                </div>
                <div className="rounded-lg bg-primary/10 p-2.5">
                  <span className="block text-primary font-medium">Total Workload</span>
                  <span className="font-display text-base font-bold text-primary">
                    Not recorded
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-border p-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Assigned Courses:</span>
                  <span className="font-semibold text-foreground">{selectedFaculty.subject || "Not recorded"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Faculty Cabin:</span>
                  <span className="font-semibold text-foreground">{selectedFaculty.cabin || "Not recorded"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Official Email:</span>
                  <span className="font-semibold text-foreground">{selectedFaculty.email}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Research Publications:</span>
                  <span className="font-semibold text-foreground">Not recorded</span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  onClick={() => setSelectedFaculty(null)}
                  className="rounded-lg border border-border px-4 py-2 font-semibold text-foreground hover:bg-muted"
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    setMessageSubject(`Academic Notice: ${selectedFaculty.subject || "Not recorded"}`);
                    setMessageBody("");
                    setMessageModalOpen(true);
                  }}
                  disabled={liveSession}
                className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {liveSession ? "Messaging unavailable" : "Preview Message"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}


    </div>
  );
}
