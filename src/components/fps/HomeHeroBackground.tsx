import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { STRIKE_SHOWCASE } from "@/lib/fps/showcase";

/** Decorative video; the first render and playback failures keep the existing hero image. */
export function HomeHeroBackground() {
  const [enabled, setEnabled] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const media = matchMedia(
      "(min-width: 768px) and (hover: hover) and (prefers-reduced-motion: no-preference)",
    );
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection;
    const update = () => setEnabled(media.matches && !connection?.saveData);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const element = video.current;
    if (!enabled || failed || !element) return;
    let visible = true;
    const update = () => {
      if (paused || document.hidden || !visible) element.pause();
      else void element.play().catch(() => setPlaying(false));
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      update();
    });
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
      element.pause();
    };
  }, [enabled, failed, paused]);

  return (
    <>
      <div className="strike-stage-room" aria-hidden="true">
        <img
          src={STRIKE_SHOWCASE}
          alt=""
          width={1672}
          height={941}
          fetchPriority="high"
          decoding="async"
        />
        {enabled && !failed && (
          <video
            ref={video}
            className={`strike-stage-video${playing ? " is-playing" : ""}`}
            src="/media/home-gameplay-v1.mp4"
            muted
            loop
            playsInline
            autoPlay
            preload="metadata"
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
      {enabled && !failed && playing && (
        <button
          type="button"
          className="strike-video-toggle"
          onClick={() => setPaused(!paused)}
          aria-label={paused ? "Play background video" : "Pause background video"}
          title={paused ? "Play background video" : "Pause background video"}
        >
          {paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
        </button>
      )}
    </>
  );
}
