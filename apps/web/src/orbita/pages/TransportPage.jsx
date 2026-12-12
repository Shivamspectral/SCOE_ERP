import React from "react";
import { Breadcrumb } from "../components/Breadcrumb";
import { usePortal } from "../context/PortalContext";

export function TransportPage() {
  const { backendConfigured, isAuthenticated, session } = usePortal();
  const liveSession = Boolean(backendConfigured && isAuthenticated && session?.access_token);

  return (
    <div className="space-y-6 animate-fade-in-up">
      <Breadcrumb
        title="Campus Transport"
        subtitle="Institutional route, fleet and transport-pass management"
      />
      <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        {liveSession
          ? "The transport service is not connected to institutional records yet. No routes, vehicle details, live tracking or pass requests are available."
          : "Sign in with an authenticated staff account to access institutional transport records."}
      </p>
    </div>
  );
}
