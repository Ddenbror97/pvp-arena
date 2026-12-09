import { useEffect, useRef, useState } from "react";
import { HOME_HERO_POSTER, HOME_HERO_VIDEO, HOME_HERO_VIDEO_MEDIA } from "@/lib/fps/home-hero";

/** The video's first frame stays visible until playback, including on a cold page load. */
export function HomeHeroBackground() {
  const [enabled, setEnabled] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const standby = useRef<HTMLVideoElement>(null);
  const active = useRef(0);
  const [front, setFront] = useState(0);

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
    const elements = [video.current, standby.current];
    const element = elements[0];
    if (!enabled || failed || !element || !elements[1]) return;
    let visible = true;
    let live = true;
    let swapping = false;
    const update = () => {
      for (let i = 0; i < elements.length; i++) {
        const item = elements[i]!;
        if (document.hidden || !visible || i !== active.current) item.pause();
        else
          void item
            .play()
            .then(() => {
              if (live) setPlaying(true);
            })
            .catch(() => {});
      }
    };
    const callbacks: number[] = [];
    const watch = (index: number) => {
      const item = elements[index]!;
      callbacks[index] = item.requestVideoFrameCallback(() => {
        if (!live) return;
        if (
          active.current === index &&
          !swapping &&
          visible &&
          !document.hidden &&
          Number.isFinite(item.duration) &&
          item.duration - item.currentTime < 0.12
        ) {
          const nextIndex = 1 - index;
          const next = elements[nextIndex]!;
          // Keep the current video visible until the next decoder presents its first frame.
          if (next.readyState >= 2 && next.currentTime < 0.1) {
            swapping = true;
            void next
              .play()
              .then(() => {
                if (!live || document.hidden || !visible) {
                  next.pause();
                  swapping = false;
                  return;
                }
                active.current = nextIndex;
                setFront(nextIndex);
                item.pause();
                item.currentTime = 0;
                swapping = false;
              })
              .catch(() => {
                swapping = false;
              });
          }
        }
        watch(index);
      });
    };
    watch(0);
    watch(1);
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
      live = false;
      elements.forEach((item, i) => {
        if (item) {
          item.cancelVideoFrameCallback(callbacks[i]!);
          item.pause();
        }
      });
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
      document.removeEventListener("pointerdown", update);
      document.removeEventListener("keydown", update);
      element.pause();
    };
  }, [enabled, failed]);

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
        {!failed &&
          [0, 1].map((index) => (
            <video
              ref={index === 0 ? video : standby}
              key={index}
              className={`strike-stage-video${playing && front === index ? " is-playing" : ""}`}
              poster={HOME_HERO_POSTER}
              muted
              loop
              playsInline
              autoPlay={index === 0}
              preload="auto"
              disablePictureInPicture
              tabIndex={-1}
              onPlaying={() => {
                if (active.current === index) setPlaying(true);
              }}
              onError={() => {
                setFailed(true);
                setPlaying(false);
              }}
            >
              <source src={HOME_HERO_VIDEO} type="video/mp4" media={HOME_HERO_VIDEO_MEDIA} />
            </video>
          ))}
      </div>
    </>
  );
}
