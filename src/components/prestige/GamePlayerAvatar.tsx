import { usePrestigeIdentities } from "./PrestigeProvider";
import { PlayerPrestigeIdentity, reservedCrownHeadroom } from "./PlayerPrestigeIdentity";

/** The same equipped identity as chat, with crown space reserved before the lookup finishes. */
export function GamePlayerAvatar({
  userId,
  src,
  name,
  size = 40,
  priority = false,
  fluid = false,
}: {
  userId?: string | null | undefined;
  src?: string | null | undefined;
  name?: string | undefined;
  size?: number | undefined;
  priority?: boolean | undefined;
  fluid?: boolean;
}) {
  const ids = userId && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(userId) ? [userId] : [];
  const identity = usePrestigeIdentities(ids).get(userId ?? "");
  return (
    <PlayerPrestigeIdentity
      avatar={src}
      name={name}
      frame={identity?.frame}
      crown={identity?.crown}
      size={fluid ? 100 : size}
      fluid={fluid}
      reserveHeadroom={!fluid}
      minHeadroom={reservedCrownHeadroom(size)}
      priority={priority}
    />
  );
}
