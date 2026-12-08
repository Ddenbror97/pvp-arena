import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";

/** OAuth creates an auth identity before the player chooses a site username. */
export function ProfileCompletionGate({ children }: { children: ReactNode }) {
  const { userId, profile } = useAuth();
  if (userId && !profile) {
    return (
      <div className="grid min-h-[50vh] place-content-center gap-2 p-6 text-center" role="status">
        <h1 className="font-display text-xl">Finish creating your account</h1>
        <p className="text-sm text-muted-foreground">Choose your username before you play.</p>
      </div>
    );
  }
  return children;
}
