import { useRef, useState } from "react";

function clock(seconds: number) {
  return (
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0")
  );
}

// Summarize the server-generated waveform preview without downloading the whole recording.
function peaks(img: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 40;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, 160, 40);
  const pixels = ctx.getImageData(0, 0, 160, 40).data;
  const values = Array.from({ length: 16 }, (_, i) => {
    let peak = 0;
    for (let x = i * 10; x < i * 10 + 10; x++)
      for (let y = 0; y < 40; y++) {
        const index = (y * 160 + x) * 4;
        if (pixels[index + 3] > 32 && pixels[index + 1] > 40)
          peak = Math.max(peak, Math.abs(19.5 - y));
      }
    return peak;
  });
  const max = Math.max(1, ...values);
  return values.map((v) => Math.round(5 + (19 * v) / max));
}
export function VoicePlayer({
  src,
  waveform,
}: {
  src: string;
  waveform?: string;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false),
    [elapsed, setElapsed] = useState(0),
    [length, setLength] = useState(0),
    [speed, setSpeed] = useState(1),
    [error, setError] = useState(false),
    [bars, setBars] = useState<number[]>([]);
  const progress = length ? elapsed / length : 0;
  const time = clock(playing || elapsed ? elapsed : length);
  return (
    <div className="voice">
      <audio
        ref={player}
        preload="metadata"
        src={src}
        onDurationChange={(e) => {
          if (Number.isFinite(e.currentTarget.duration))
            setLength(e.currentTarget.duration);
        }}
        onTimeUpdate={(e) => setElapsed(e.currentTarget.currentTime)}
        onPlay={(e) => {
          document.querySelectorAll("audio").forEach((x) => {
            if (x !== e.currentTarget) x.pause();
          });
          setPlaying(true);
          setError(false);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setElapsed(0);
        }}
        onError={() => setError(true)}
      />
      {waveform && (
        <img
          alt=""
          aria-hidden="true"
          loading="lazy"
          src={waveform}
          onLoad={(e) => setBars(peaks(e.currentTarget))}
        />
      )}
      <button
        type="button"
        className="voice-play"
        aria-label={playing ? "Pause audio" : "Play audio"}
        onClick={() => {
          const el = player.current;
          if (!el) return;
          if (el.paused) void el.play().catch(() => setError(true));
          else el.pause();
        }}
      >
        <svg
          viewBox="0 0 18 18"
          width="17"
          height="17"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d={playing ? "M4 3h4v12H4zM11 3h4v12h-4z" : "M5 3v12l10-6z"} />
        </svg>
      </button>
      <div className="voice-track">
        <svg viewBox="0 0 80 28" preserveAspectRatio="none" aria-hidden="true">
          {(bars.length && Math.max(...bars) > Math.min(...bars)
            ? bars
            : [7, 12, 19, 12, 9, 21, 15, 8, 16, 22, 11, 7, 14, 18, 10, 6]
          ).map((height, i) => (
            <rect
              key={i}
              x={1 + i * 5}
              y={(28 - height) / 2}
              width="2.6"
              height={height}
              rx="1.3"
              fill={i < progress * 16 ? "#00575e" : "#009da5"}
            />
          ))}
        </svg>
        <input
          type="range"
          aria-label="Seek audio"
          aria-valuetext={clock(elapsed) + " of " + clock(length)}
          min={0}
          max={length || 1}
          step={0.1}
          value={Math.min(elapsed, length)}
          disabled={!length}
          onChange={(e) => {
            if (player.current)
              player.current.currentTime = Number(e.target.value);
          }}
        />
      </div>
      <button
        type="button"
        className="voice-duration"
        title={"Playback speed " + speed + "× · Click to change"}
        aria-label={time + ", change playback speed, " + speed + "×"}
        onClick={() => {
          const next = speed === 1 ? 1.5 : 1;
          if (player.current) player.current.playbackRate = next;
          setSpeed(next);
        }}
      >
        {time}
        {speed !== 1 && <small>{speed}×</small>}
      </button>
      {error && <small role="alert">Audio unavailable</small>}
    </div>
  );
}
