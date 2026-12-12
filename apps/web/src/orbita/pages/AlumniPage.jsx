import React from "react";
import { Breadcrumb } from "../components/Breadcrumb";
import { usePortal } from "../context/PortalContext";

export function AlumniPage() {
  const { backendConfigured, isAuthenticated, session } = usePortal();
  const liveSession = Boolean(backendConfigured && isAuthenticated && session?.access_token);

  return (
    <div className="space-y-6 animate-fade-in-up">
      <Breadcrumb
        title="Alumni Network & Mentorship"
        subtitle="Institutional alumni directory and mentorship coordination"
      />
      <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        {liveSession
          ? "The institutional alumni directory and mentorship request service are not connected yet. No alumni contact details or mentorship records are available."
          : "Sign in with an authenticated staff account to access institutional alumni records."}
      </p>
    </div>
  );
}
