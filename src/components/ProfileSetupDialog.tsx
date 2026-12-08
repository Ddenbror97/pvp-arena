import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { adoptDiscordAvatar } from "@/lib/discord-avatar";
import { useAuth } from "@/lib/auth";
import { friendlyError } from "@/lib/jackpot/errors";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PromoCodeField } from "@/components/promo/PromoCodePanel";
import { peekPromoCode, rememberPromoCode } from "@/lib/promo/claim";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  USERNAME_HINT,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
  usernameProblem,
} from "@/lib/username";

export function ProfileSetupDialog() {
  const { needsProfile, refreshProfile, session } = useAuth();
  const [username, setUsername] = useState("");
  const [promo, setPromo] = useState(() => peekPromoCode());
  const [age, setAge] = useState(false);
  const [busy, setBusy] = useState(false);
  // No account without a username of at least 3 characters (owner, 2026-12-07): said here as
  // it is typed; ensure_profile and the profiles table refuse anything else anyway.
  const problem = usernameProblem(username);

  async function save() {
    if (problem) return;
    setBusy(true);
    rememberPromoCode(
      promo,
      session?.user.id ? { kind: "account", accountId: session.user.id } : undefined,
    );
    const { data, error } = await supabase.rpc("ensure_profile", {
      p_username: username,
      p_age_confirmed: age,
    });
    if (error) {
      setBusy(false);
      toast.error(friendlyError(error));
      return;
    }
    const created =
      !!data && typeof data === "object" && (data as { created?: boolean }).created === true;
    if (created) await adoptDiscordAvatar(session?.user);
    setBusy(false);
    await refreshProfile();
  }

  return (
    <Dialog open={needsProfile}>
      <DialogContent className="[&>button]:hidden">
        <DialogHeader>
          <DialogTitle className="font-display">Pick your username</DialogTitle>
          <DialogDescription>This is how other players see you.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="username"
            aria-label="Username"
            minLength={USERNAME_MIN}
            maxLength={USERNAME_MAX}
            pattern={USERNAME_PATTERN}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={username.length > 0 && problem !== null}
            aria-describedby="setup-username-hint"
            required
          />
          <p
            id="setup-username-hint"
            className={
              username.length > 0 && problem
                ? "text-xs text-destructive"
                : "text-xs text-muted-foreground"
            }
          >
            {username.length > 0 && problem ? problem : USERNAME_HINT}
          </p>
        </div>
        <PromoCodeField id="setup-promo" value={promo} onChange={setPromo} />
        <div className="flex items-center gap-2">
          <Checkbox id="age2" checked={age} onCheckedChange={(v) => setAge(v === true)} />
          <Label htmlFor="age2" className="text-sm">
            I confirm I am 18 or older
          </Label>
        </div>
        <Button onClick={save} disabled={busy || !age || problem !== null}>
          Continue
        </Button>
      </DialogContent>
    </Dialog>
  );
}
