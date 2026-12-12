import React from "react";
import { Breadcrumb } from "../components/Breadcrumb";
import { usePortal } from "../context/PortalContext";

export function SportsPage() {
  const { backendConfigured, isAuthenticated, session } = usePortal();
  const liveSession = Boolean(backendConfigured && isAuthenticated && session?.access_token);

  return (
    <div className="space-y-6 animate-fade-in-up">
      <Breadcrumb
        title="Sports & Recreation"
        subtitle="Institutional sports facilities and booking management"
      />
      <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        {liveSession
          ? "The verified sports-facility inventory and booking service are not connected yet. No facility or booking records are available."
          : "Sign in with an authenticated staff account to access institutional sports records."}
      </p>
    </div>
  );
}
