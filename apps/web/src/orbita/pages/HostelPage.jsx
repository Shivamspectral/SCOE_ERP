import React from "react";
import { Breadcrumb } from "../components/Breadcrumb";
import { usePortal } from "../context/PortalContext";

export function HostelPage() {
  const { backendConfigured, isAuthenticated, session } = usePortal();
  const liveSession = Boolean(backendConfigured && isAuthenticated && session?.access_token);

  return (
    <div className="space-y-6 animate-fade-in-up">
      <Breadcrumb
        title="Hostel Management"
        subtitle="Institutional hostel inventory, resident services and approvals"
      />
      <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        {liveSession
          ? "The hostel service is not connected to institutional records yet. No room inventory, resident details or gate-pass requests are available."
          : "Sign in with an authenticated staff account to access institutional hostel records."}
      </p>
    </div>
  );
}
