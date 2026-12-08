import { useEffect, useRef, useState } from "react";
import { HOME_HERO_POSTER, HOME_HERO_VIDEO, HOME_HERO_VIDEO_MEDIA } from "@/lib/fps/home-hero";

/** The video's first frame stays visible until playback, including on a cold page load. */
export function HomeHeroBackground() {
  const [enabled, setEnabled] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const media = matchMedia(HOME_HERO_VIDEO_MEDIA);
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection;
    const update = () => setEnabled(media.matches && !connection?.saveData);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    // The static host does not serve byte ranges. Fetch this short clip once so media
    // seeking and looping use a local Blob instead of stalling on a partial request.
    setFailed(false);
    void (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const response = await fetch(HOME_HERO_VIDEO, {
            signal: controller.signal,
            // A failed preloaded body must not be reused on the next attempt.
            cache: attempt ? "reload" : "default",
          });
          if (!response.ok) throw new Error("Background video unavailable");
          const blob = await response.blob();
          if (controller.signal.aborted) return;
          objectUrl = URL.createObjectURL(blob);
          setSource(objectUrl);
          return;
        } catch {
          if (controller.signal.aborted) return;
        }
      }
      setFailed(true);
    })();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setSource(null);
    };
  }, [enabled]);

  useEffect(() => {
    const element = video.current;
    if (!enabled || failed || !element) return;
    let visible = true;
    const update = () => {
      if (document.hidden || !visible) element.pause();
      else void element.play().catch(() => setPlaying(false));
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      update();
    });
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    document.addEventListener("pointerdown", update);
    document.addEventListener("keydown", update);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
      document.removeEventListener("pointerdown", update);
      document.removeEventListener("keydown", update);
      element.pause();
    };
  }, [enabled, failed, source]);

  return (
    <>
      <div className="strike-stage-room" aria-hidden="true">
        <img
          src={HOME_HERO_POSTER}
          alt=""
          width={1672}
          height={941}
          fetchPriority="high"
          decoding="async"
        />
        {enabled && !failed && source && (
          <video
            ref={video}
            className={`strike-stage-video${playing ? " is-playing" : ""}`}
            src={source}
            poster={HOME_HERO_POSTER}
            muted
            loop
            playsInline
            autoPlay
            preload="auto"
            disablePictureInPicture
            tabIndex={-1}
            onPlaying={() => setPlaying(true)}
            onError={() => {
              setFailed(true);
              setPlaying(false);
            }}
          />
        )}
      </div>
    </>
  );
}
