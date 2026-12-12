import React, { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, LoaderCircle, ShieldAlert, Trash2, UploadCloud } from "lucide-react";
import { usePortal } from "../context/PortalContext";
import { supabase } from "../lib/supabase";

function parseCsv(source) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  if (!rows.length) return [];
  const headers = rows.shift().map((value) => value.trim().replace(/^\uFEFF/, "").toLowerCase());
  const aliases = { name: "full_name", username: "email", staff_name: "full_name", registrationid: "registration_id", "registration id": "registration_id" };
  const normalized = headers.map((header) => aliases[header] || header);
  if (!normalized.some((key) => ["full_name", "email", "registration_id"].includes(key))) {
    throw new Error("Include at least one column: full_name, email, or registration_id.");
  }
  return rows.map((values) => Object.fromEntries(normalized.map((key, index) => [key, (values[index] ?? "").trim()])))
    .filter((item) => item.full_name || item.email || item.registration_id);
}

export function BulkAccountDeletionPage() {
  const { session, userRole } = usePortal();
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState("");
  const [previewData, setPreviewData] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [running, setRunning] = useState(false);

  const allowed = ["Principal", "Super Admin", "Administrator"].includes(userRole);
  const previewRows = useMemo(() => previewData?.results?.slice(0, 100) ?? [], [previewData]);
  const departmentSummary = useMemo(() => {
    const counts = new Map();
    for (const item of previewData?.results ?? []) {
      const department = item.department || "Unassigned";
      counts.set(department, (counts.get(department) || 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [previewData]);
  const canDelete = Boolean(previewData && previewData.matched > 0 &&
    previewData.unmatched === 0 && previewData.ambiguous === 0 && previewData.duplicates === 0);
  const expectedConfirmation = previewData ? `DELETE ${previewData.matched} ACCOUNTS` : "";

  const onFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    setMessage("");
    setPreviewData(null);
    setConfirmation("");
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) {
        throw new Error("Please save your Excel sheet as CSV (.csv) and upload that file.");
      }
      const parsed = parseCsv(await file.text());
      if (!parsed.length) throw new Error("The CSV does not contain any account rows.");
      if (parsed.length > 600) throw new Error("A batch can contain up to 600 accounts.");
      setRows(parsed);
      setFileName(file.name);
    } catch (err) {
      setRows([]);
      setFileName("");
      setError(err instanceof Error ? err.message : "Could not read this CSV file.");
    }
    event.target.value = "";
  };

  const runPreview = async () => {
    if (!session?.access_token) { setError("Sign in to the live ERP as an active Principal or Administrator."); return; }
    if (!rows.length) { setError("Upload a CSV file first."); return; }
    setRunning(true);
    setError("");
    setMessage("");
    setPreviewData(null);
    setConfirmation("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("bulk-account-delete", {
        body: { mode: "preview", rows },
      });
      if (invokeError || !data || !Array.isArray(data.results)) {
        throw new Error(invokeError?.message || data?.error || "The server could not prepare an account preview.");
      }
      setPreviewData(data);
      setMessage(`Preview ready: ${data.matched} exact matches found.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview failed.");
    } finally {
      setRunning(false);
    }
  };

  const runDeletion = async () => {
    if (!canDelete || confirmation !== expectedConfirmation) return;
    if (!window.confirm(`Permanently delete ${previewData.matched} matched accounts, their linked ERP records, and their audit-log history? This cannot be undone.`)) return;
    setRunning(true);
    setError("");
    setMessage("Deleting matched accounts and related records…");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("bulk-account-delete", {
        body: {
          mode: "delete",
          rows,
          user_ids: previewData.matched_user_ids,
          confirmation,
        },
      });
      if (invokeError || !data || data.mode !== "delete") {
        throw new Error(invokeError?.message || data?.error || "The server did not confirm the deletion.");
      }
      setMessage(`Completed: ${data.deleted} accounts permanently deleted. Related profiles, roles, notifications, linked records, and audit history were removed.`);
      setRows([]);
      setFileName("");
      setPreviewData(null);
      setConfirmation("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Deletion failed or could not be confirmed. Run preview again before retrying.");
      setMessage("");
    } finally {
      setRunning(false);
    }
  };

  if (!allowed) {
    return <section className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-8">
      <ShieldAlert className="mb-4 h-8 w-8 text-muted-foreground" />
      <h1 className="text-2xl font-bold">Bulk account deletion</h1>
      <p className="mt-3 text-sm text-muted-foreground">This destructive tool is restricted to active Principal and Administrator accounts. The Edge Function independently verifies your real Supabase session and role.</p>
    </section>;
  }

  return <div className="mx-auto max-w-5xl space-y-6">
    <header>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-destructive">Identity & access · Destructive action</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Bulk account deletion</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">Upload a staff list, preview exact matches against SCOE profiles, and permanently remove selected accounts through Supabase Auth Admin.</p>
    </header>

    <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div>
          <h2 className="font-semibold">Permanent deletion includes audit history</h2>
          <p className="mt-1 text-sm text-muted-foreground">The deletion removes each selected Auth account, ERP profile, role assignments, notifications, account-owned records, linked HR profile records, and audit-log entries where that account was the actor. Unrelated users, institutional records, tables, and migrations are preserved. The signed-in administrator and the last active Principal/Administrator are protected.</p>
        </div>
      </div>
    </section>

    <section className="rounded-2xl border border-border bg-card p-6">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-3"><FileSpreadsheet className="h-5 w-5 text-primary" /></div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">1. Upload the account list</h2>
          <p className="mt-1 text-sm text-muted-foreground">Use columns <code>full_name</code>, <code>email</code>, and/or <code>registration_id</code>. Exact full-name matching is supported; email or registration ID is recommended when names may repeat. You can prepare the list in Excel and save it as CSV.</p>
          <p className="mt-2 text-xs text-muted-foreground">CSV only · up to 600 rows · accepted name aliases: <code>name</code>, <code>staff_name</code>, <code>username</code></p>
        </div>
      </div>
      <label className="mt-5 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/20 px-5 py-8 text-center hover:bg-muted/40">
        <UploadCloud className="h-8 w-8 text-muted-foreground" />
        <span className="mt-3 font-semibold">{fileName || "Choose account CSV"}</span>
        <span className="mt-1 text-sm text-muted-foreground">{rows.length ? `${rows.length} account rows loaded` : "Choose a CSV exported from Excel"}</span>
        <input type="file" accept=".csv,text/csv" onChange={onFile} className="sr-only" disabled={running} />
      </label>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Nothing is deleted during upload or preview.</p>
        <button onClick={runPreview} disabled={running || !rows.length} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">
          {running ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />}
          {running ? "Checking accounts…" : "Preview matched accounts"}
        </button>
      </div>
    </section>

    {previewData && <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="grid gap-3 border-b border-border p-5 sm:grid-cols-4">
        <div><p className="text-xs text-muted-foreground">Uploaded rows</p><p className="mt-1 text-2xl font-semibold">{previewData.total_rows}</p></div>
        <div><p className="text-xs text-muted-foreground">Exact matches</p><p className="mt-1 text-2xl font-semibold text-emerald-600">{previewData.matched}</p></div>
        <div><p className="text-xs text-muted-foreground">Unmatched / ambiguous</p><p className="mt-1 text-2xl font-semibold text-amber-600">{previewData.unmatched + previewData.ambiguous}</p></div>
        <div><p className="text-xs text-muted-foreground">Duplicate rows</p><p className="mt-1 text-2xl font-semibold">{previewData.duplicates}</p></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
        <div><h2 className="font-semibold">2. Review before deletion</h2><p className="mt-1 text-sm text-muted-foreground">Showing up to 100 rows. All rows must match exactly before deletion is enabled.</p></div>
        <span className="text-xs font-medium text-muted-foreground">{canDelete ? "All rows verified" : "Resolve every row first"}</span>
      </div>
      {departmentSummary.length > 0 && <div className="border-b border-border p-5">
        <h3 className="font-semibold">Department breakdown</h3>
        <p className="mt-1 text-sm text-muted-foreground">Accounts in this batch, grouped by their department.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {departmentSummary.map(([department, count]) => <div key={department} className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2">
            <span className="text-sm font-medium">{department}</span>
            <span className="text-sm tabular-nums text-muted-foreground">{count}</span>
          </div>)}
        </div>
      </div>}
      <div className="max-h-[28rem] overflow-auto">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-muted text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-3">CSV row</th><th className="px-4 py-3">Name</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Department</th><th className="px-4 py-3">Role(s)</th><th className="px-4 py-3">Match</th></tr></thead>
          <tbody>{previewRows.map((item) => <tr key={item.row} className="border-t border-border">
            <td className="px-4 py-3">{item.row}</td>
            <td className="px-4 py-3 font-medium">{item.full_name || "—"}</td>
            <td className="px-4 py-3">{item.email || "—"}</td>
            <td className="px-4 py-3">{item.department || "Unassigned"}</td>
            <td className="px-4 py-3">{item.roles?.join(", ") || "No active role"}</td>
            <td className="px-4 py-3">{item.status === "matched" ? <span className="text-emerald-600">Matched</span> : <span className="text-amber-600">{item.status}: {item.error}</span>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {canDelete && <div className="space-y-4 border-t border-border p-5">
        <div>
          <label className="text-sm font-semibold" htmlFor="bulk-delete-confirm">Type <code>{expectedConfirmation}</code> to enable permanent deletion</label>
          <input id="bulk-delete-confirm" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} placeholder={expectedConfirmation} className="mt-2 w-full max-w-sm rounded-lg border border-border bg-background px-3 py-2 text-sm" disabled={running} />
        </div>
        <button onClick={runDeletion} disabled={running || confirmation !== expectedConfirmation} className="inline-flex items-center gap-2 rounded-lg bg-destructive px-4 py-2.5 text-sm font-semibold text-destructive-foreground disabled:cursor-not-allowed disabled:opacity-50">
          {running ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          {running ? "Deleting accounts…" : `Permanently delete ${previewData.matched} accounts`}
        </button>
      </div>}
    </section>}

    {(message || error) && <section className="rounded-xl border border-border bg-card p-4">
      {message && <p className="flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{message}</p>}
      {error && <p className="mt-2 flex items-start gap-2 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
    </section>}
  </div>;
}
