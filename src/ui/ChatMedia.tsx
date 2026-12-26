import { useEffect, useRef, useState } from "react";
import { api, surface } from "./api";
import {
  formats,
  limits,
  type FileKind,
  type Content,
  type Pin,
} from "../chat/content";
import type { Ticket } from "../chat/types";
import { VoicePlayer } from "./VoicePlayer";
import { LocationMap } from "./LocationMap";
import { MentionText } from "./Mentions";

function usePlaceName(point: Pin | null, visible = true) {
  const [match, setMatch] = useState({ key: "", label: "" });
  const lat = point?.lat,
    lng = point?.lng;
  const automatic =
    !point?.title ||
    ["Pinned location", "Current location", "Shared location"].includes(
      point.title,
    );
  const key = lat + "," + lng;
  useEffect(() => {
    if (!visible || !automatic || lat == null || lng == null) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { placeName } = await import("./placeName");
        const label = await placeName(lat, lng, ctrl.signal);
        if (!ctrl.signal.aborted) setMatch({ key, label });
      } catch {
        // The pin and map link remain usable without map labels.
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [lat, lng, key, automatic, visible]);
  return (
    (automatic && match.key === key && match.label) ||
    point?.title ||
    "Shared location"
  );
}

function MapPreview({ point, message }: { point: Pin; message: string }) {
  const [src, setSrc] = useState("");
  const [fallback, setFallback] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const title = usePlaceName(point, visible);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(card.current!);
    return () => observer.disconnect();
  }, []);

  const { lat, lng } = point;
  const [place, ...address] = title.split(",").map((part) => part.trim());
  const maps =
    "https://www.google.com/maps/search/?api=1&query=" + lat + "%2C" + lng;
  useEffect(() => {
    if (!visible) return;
    const ctrl = new AbortController();
    let url = "";
    setSrc("");
    setFallback(false);

    const timer = setTimeout(async () => {
      try {
        const result = await fetch("/api/chat-map", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Support-Surface": surface(),
          },
          body: JSON.stringify({ message }),
          signal: ctrl.signal,
        });
        if (
          result.ok &&
          result.headers.get("content-type")?.startsWith("image/")
        ) {
          const blob = await result.blob();
          if (!ctrl.signal.aborted) {
            url = URL.createObjectURL(blob);
            setSrc(url);
          }
        } else if (
          !ctrl.signal.aborted &&
          (result.status === 204 || result.status >= 500)
        )
          setFallback(true);
      } catch {
        if (!ctrl.signal.aborted) setFallback(true);
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [message, lat, lng, visible]);
  return (
    <div className="location-preview" ref={card}>
      {src ? (
        <div className="map-pin">
          <img src={src} alt="Map of the shared point" />
          <i className="location-marker" aria-hidden="true" />
        </div>
      ) : fallback ? (
        <LocationMap point={point} />
      ) : (
        <div className="map-pin" aria-hidden="true" />
      )}
      <a
        className="place-link"
        href={maps}
        target="_blank"
        rel="noopener noreferrer"
        title={title + " · Open in Google Maps"}
        aria-label={title + " · Open in Google Maps"}
      >
        <strong>{place}</strong>
        <span>
          {address.join(", ") || lat.toFixed(5) + ", " + lng.toFixed(5)}
        </span>
      </a>
      {src && title.startsWith("Near ") && (
        <small>
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © OpenStreetMap
          </a>
        </small>
      )}
    </div>
  );
}

export function ChatMedia({
  content: c,
  message,
  agent,
}: {
  content: Content;
  message: string;
  agent?: boolean;
}) {
  const [index, setIndex] = useState(0),
    dialog = useRef<HTMLDialogElement>(null);
  const url = (id: string, preview = false) =>
    "/api/uploads/" +
    id +
    "?surface=" +
    surface() +
    (preview ? "&preview=1" : "");
  if (c.type === "location")
    return <MapPreview point={c.pin} message={message} />;
  const id = c.ids[0];
  return (
    <div className="sent-media" onTouchStart={(e) => e.stopPropagation()}>
      {c.type === "photo" ? (
        <>
          <div className={"photo-grid " + (c.ids.length === 1 ? "single" : "")}>
            {c.ids.slice(0, 4).map((file, i) => (
              <button
                type="button"
                key={file}
                onClick={() => {
                  setIndex(i);
                  dialog.current?.showModal();
                }}
              >
                <img
                  loading="lazy"
                  src={url(file, true)}
                  alt={"Photo " + (i + 1)}
                />
                {i === 3 && c.ids.length === 5 && <span>+1</span>}
              </button>
            ))}
          </div>
          <dialog
            ref={dialog}
            className="photo-lightbox"
            aria-label="Photo viewer"
          >
            <div>
              <button type="button" onClick={() => dialog.current?.close()}>
                Close
              </button>
              {c.ids.length > 1 && (
                <>
                  <button
                    type="button"
                    disabled={!index}
                    onClick={() => setIndex(index - 1)}
                  >
                    Previous
                  </button>
                  {index + 1} / {c.ids.length}
                  <button
                    type="button"
                    disabled={index === c.ids.length - 1}
                    onClick={() => setIndex(index + 1)}
                  >
                    Next
                  </button>
                </>
              )}
            </div>
            <a href={url(c.ids[index])} target="_blank" rel="noreferrer">
              <img loading="lazy" src={url(c.ids[index])} alt="Full photo" />
            </a>
          </dialog>
        </>
      ) : c.type === "video" ? (
        <video
          controls
          playsInline
          poster={url(id, true)}
          preload="none"
          src={url(id)}
        />
      ) : (
        <VoicePlayer src={url(id)} waveform={url(id, true)} />
      )}
      {c.caption && (
        <div>{agent ? <MentionText text={c.caption} /> : c.caption}</div>
      )}
    </div>
  );
}

type Selected = {
  file: File;
  url: string;
  id?: string;
  uploaded?: boolean;
  recorded?: boolean;
};
type Policy = { url: string; fields: Record<string, string> };
async function transfer(
  file: File,
  policy: Policy | null,
  id: string,
  signal: AbortSignal,
  progress: (s: string) => void,
) {
  await new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    xhr.open("POST", policy?.url || "/api/uploads/" + id);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        progress("Uploading " + Math.round((100 * e.loaded) / e.total) + "%");
    };
    xhr.timeout = 120000;
    xhr.ontimeout = () => reject(Error("Upload timed out. Try again."));
    xhr.onerror = () => reject(Error("Upload interrupted. Try again."));
    xhr.onabort = () => reject(Error("Upload cancelled"));
    const abort = () => xhr.abort();
    signal.addEventListener("abort", abort, { once: true });
    xhr.onloadend = () => signal.removeEventListener("abort", abort);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(
            Error(
              (!policy && xhr.responseType === "json" && xhr.response?.error) ||
                "Upload failed. Retry or choose another file.",
            ),
          );
    if (policy) {
      const data = new FormData();
      for (const [k, v] of Object.entries(policy.fields)) data.append(k, v);
      data.append("file", file, "upload");
      xhr.send(data);
    } else {
      xhr.responseType = "json";
      xhr.setRequestHeader("X-Support-Surface", surface());
      xhr.send(file);
    }
  });
}
async function duration(file: Selected, kind: FileKind) {
  if (kind === "photo") return;
  const el = document.createElement(kind);
  await new Promise<void>((resolve, reject) => {
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      if (
        Number.isFinite(el.duration) &&
        el.duration > (kind === "video" ? 60 : 180) + 0.05
      )
        reject(
          Error(
            kind === "video"
              ? "Trim this video to 60 seconds or less."
              : "Choose audio up to 3 minutes.",
          ),
        );
      else resolve();
    };
    el.onerror = () => resolve();
    el.src = file.url;
  });
}
export function useMediaDraft(item: Ticket) {
  const [mode, setMode] = useState<FileKind | "location" | null>(null);
  const [files, setFiles] = useState<Selected[]>([]);
  const [point, setPoint] = useState<Pin | null>(null);
  const locationTitle = usePlaceName(point);
  const [status, setStatus] = useState(""),
    [problem, setProblem] = useState(""),
    [menu, setMenu] = useState(false);
  const [mic, setMic] = useState<MediaStream | null>(null);
  const [recording, setRecording] = useState(false),
    [elapsed, setElapsed] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null),
    urls = useRef(new Set<string>()),
    generation = useRef(0),
    job = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const panel = popup.current;
    if (!panel) {
      setMenu(false);
      return;
    }
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (!panel.contains(target) && !trigger.current?.contains(target))
        setMenu(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(false);
        trigger.current?.focus();
      }
    };
    panel.querySelector("button")?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);
  function stop() {
    const r = recorder.current;
    if (r && r.state !== "inactive") r.stop();
    r?.stream.getTracks().forEach((t) => t.stop());
    recorder.current = null;
    setMic(null);
  }
  function release() {
    generation.current++;
    job.current?.abort();
    stop();
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    urls.current.clear();
  }
  useEffect(() => () => release(), []);
  function clear() {
    release();
    setFiles([]);
    setPoint(null);
    setMode(null);
    setProblem("");
    setStatus("");
    setMenu(false);
    setRecording(false);
  }
  function add(incoming: File[], kind: FileKind, recorded = false) {
    if (!incoming.length) return;
    if (files.length + incoming.length > (kind === "photo" ? 5 : 1)) {
      setProblem("Choose up to five photos, one video or one audio file.");
      return;
    }
    if (
      incoming.some(
        (f) =>
          !formats[kind].includes(f.type.split(";")[0]) ||
          f.size === 0 ||
          f.size > limits[kind],
      )
    ) {
      setProblem(
        "Check the file format and size. Maximum " +
          limits[kind] / 1e6 +
          " MB per file.",
      );
      return;
    }
    setProblem("");
    setMode(kind);
    setMenu(false);
    const next = incoming.map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      return { file, url, recorded };
    });
    setFiles([...files, ...next]);
  }
  async function record() {
    const current = generation.current;
    let stream: MediaStream | undefined;
    try {
      setRecording(true);
      setElapsed(0);
      setProblem("");
      setMode("audio");
      setMenu(false);
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (current !== generation.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const r = new MediaRecorder(stream, { audioBitsPerSecond: 96000 }),
        chunks: Blob[] = [];
      recorder.current = r;
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        r.stream.getTracks().forEach((t) => t.stop());
        if (current !== generation.current) return;
        setRecording(false);
        setMic(null);
        add(
          [new File(chunks, "voice", { type: r.mimeType.split(";")[0] })],
          "audio",
          true,
        );
      };
      r.start();
      setMic(stream);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (current === generation.current) {
        setProblem("Microphone unavailable. Choose an audio file instead.");
        setRecording(false);
      }
    }
  }
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      if (recorder.current) setElapsed((n) => n + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(() => {
    if (elapsed >= 180 && recording) stop();
  }, [elapsed, recording]);
  function locate() {
    setMode("location");
    setMenu(false);
    setProblem("");
  }
  function findPosition() {
    setProblem("");
    setStatus("Finding location…");
    const current = ++generation.current;
    const failed = () => {
      if (current === generation.current) {
        setStatus("");
        setProblem("Location unavailable. Tap the map to choose a point.");
      }
    };
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (current === generation.current) {
          setPoint({
            lat: p.coords.latitude,
            lng: p.coords.longitude,
            title: "Current location",
            accuracy: p.coords.accuracy,
            captured: new Date(p.timestamp).toISOString(),
          });
          setStatus("");
        }
      },
      failed,
      { timeout: 12000, maximumAge: 0, enableHighAccuracy: true },
    );
  }
  const canSend = mode === "location" ? !!point && !status : files.length > 0;
  async function prepare(caption: string): Promise<Content> {
    if (!mode || !canSend) throw Error("Complete the preview first.");
    if (mode === "location")
      return { type: mode, pin: { ...point!, title: locationTitle } };
    const ctrl = new AbortController();
    job.current = ctrl;
    setStatus("Preparing attachment…");
    const ids: string[] = [];
    try {
      for (const f of files) {
        if (!f.uploaded) {
          await duration(f, mode);
          const hash = await crypto.subtle.digest(
            "SHA-256",
            await f.file.arrayBuffer(),
          );
          const checksum = btoa(String.fromCharCode(...new Uint8Array(hash)));
          const { id, policy } = await api<{
            id: string;
            policy: Policy | null;
          }>(
            "uploads",
            "POST",
            {
              checksum,
              caseId: item.id || null,
              vin: item.vin_no ?? null,
              bytes: f.file.size,
              kind: mode,
            },
            ctrl.signal,
          );
          f.id = id;
          await transfer(f.file, policy, id, ctrl.signal, setStatus);
          f.uploaded = true;
        }
        setStatus(
          "Checking file " + (ids.length + 1) + " of " + files.length + "…",
        );
        let ready = false;
        for (let i = 0; i < 45; i++) {
          if (
            (
              await api<{ ready: boolean }>(
                "uploads/" + f.id,
                "POST",
                undefined,
                ctrl.signal,
              )
            ).ready
          ) {
            ready = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 2000));
        }
        if (!ready) throw Error("Still checking this file. Retry shortly.");
        ids.push(f.id!);
      }
      ctrl.signal.throwIfAborted();
      if (mode === "audio")
        return {
          type: mode,
          ids,
          caption: caption.trim(),
          source: files[0].recorded ? "recording" : "file",
        };
      return { type: mode, ids, caption: caption.trim() };
    } finally {
      setStatus("");
    }
  }
  function choose(kind: FileKind) {
    setMenu(false);
    const el = picker.current!;
    el.accept = formats[kind].join(",");
    el.multiple = kind === "photo";
    el.value = "";
    el.onchange = () => add(Array.from(el.files ?? []), kind);
    el.click();
  }
  function controls(busy: boolean) {
    return (
      <div className="attach-area">
        <input hidden aria-label="Select attachment" type="file" ref={picker} />
        {mode && (
          <div className="attachment-draft">
            {(mode === "location" || recording || status || !files.length) && (
              <div>
                <b>
                  {mode === "location"
                    ? "Share location"
                    : recording
                      ? "Recording voice note"
                      : "Attachments"}
                </b>
                <button
                  type="button"
                  onClick={clear}
                  disabled={busy && !status}
                >
                  Cancel
                </button>
              </div>
            )}
            {mode === "location" ? (
              <>
                <div className="pin-actions">
                  <span>
                    {point ? locationTitle : "Tap the map to drop a pin"}
                  </span>
                  <button
                    type="button"
                    disabled={busy || !!status}
                    onClick={findPosition}
                  >
                    Use current location
                  </button>
                </div>
                <LocationMap
                  point={point}
                  disabled={busy}
                  onPick={(pin) => {
                    generation.current++;
                    setProblem("");
                    setStatus("");
                    setPoint(pin);
                  }}
                />
              </>
            ) : (
              <>
                {recording ? (
                  <div className="recording-row">
                    {mic ? (
                      <LiveWave stream={mic} />
                    ) : (
                      <small>Waiting for microphone…</small>
                    )}
                    <button type="button" onClick={stop}>
                      Stop recording · {Math.floor(elapsed / 60)}:
                      {String(elapsed % 60).padStart(2, "0")}
                    </button>
                  </div>
                ) : (
                  <div
                    className={"draft-files draft-" + mode}
                    aria-label="Attachment previews"
                  >
                    {files.map((f, index) => (
                      <div key={f.url}>
                        {mode === "photo" ? (
                          <img src={f.url} alt="Photo preview" />
                        ) : mode === "video" ? (
                          <video playsInline controls src={f.url} />
                        ) : (
                          <VoicePlayer src={f.url} />
                        )}
                        <button
                          type="button"
                          className="remove-preview"
                          aria-label={"Remove " + mode + " " + (index + 1)}
                          title={"Remove " + f.file.name}
                          disabled={busy}
                          onClick={() => {
                            if (files.length === 1) return clear();
                            URL.revokeObjectURL(f.url);
                            urls.current.delete(f.url);
                            setFiles(files.filter((v) => v !== f));
                            setProblem("");
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    {((mode === "photo" && files.length < 5) ||
                      !files.length) && (
                      <button
                        type="button"
                        disabled={busy}
                        className="add-preview"
                        aria-label={"Choose " + mode}
                        title={"Choose " + mode}
                        onClick={() => choose(mode)}
                      >
                        +
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
            {status && <small role="status">{status}</small>}
            <small className="retention-hint">
              Sent attachments and pins are kept indefinitely by default.
            </small>
          </div>
        )}
        {problem && <small role="alert">{problem}</small>}
      </div>
    );
  }
  return {
    mode,
    canSend,
    record,
    clear,
    controls,
    prepare,
    menu,
    trigger,
    popup: menu && (
      <div
        ref={popup}
        id="attachment-options"
        role="group"
        aria-label="Attachments"
        className="attach-menu"
      >
        <button
          type="button"
          onClick={() => choose("photo")}
          title="Up to 5 photos · 10 MB each"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="#429eff">
            <path
              fillRule="evenodd"
              d="M6 3h14a2 2 0 0 1 2 2v13H6zM8 16h12l-4-6-3 4-2-2zM9 8a1.6 1.6 0 1 0 3.2 0A1.6 1.6 0 1 0 9 8"
            />
            <path d="M2 7h2v13h14v2H4a2 2 0 0 1-2-2z" />
          </svg>
          Photos
        </button>
        <button
          type="button"
          onClick={() => choose("video")}
          title="Up to 60 seconds · 50 MB"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="#ff5799">
            <rect x="2" y="5" width="14" height="14" rx="3" />
            <path d="M17 10l5-4v12l-5-4z" />
          </svg>
          Video
        </button>
        <button
          type="button"
          onClick={() => choose("audio")}
          title="Up to 3 minutes · 10 MB"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="#ff934f">
            <path d="M2 12a10 10 0 0 1 20 0v6a3 3 0 0 1-3 3h-3v-9h4a8 8 0 0 0-16 0h4v9H5a3 3 0 0 1-3-3z" />
          </svg>
          Audio file
        </button>
        <button type="button" onClick={record} title="Record up to 3 minutes">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="#b396ff">
            <rect x="9" y="2" width="6" height="13" rx="3" />
            <path
              d="M5 11a7 7 0 0 0 14 0M12 18v4"
              fill="none"
              stroke="#b396ff"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
          Record voice
        </button>
        <button type="button" onClick={locate} title="Share a one-time pin">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="#25d5a1">
            <path
              fillRule="evenodd"
              d="M12 22S4 15 4 10a8 8 0 1 1 16 0c0 5-8 12-8 12zm0-15a3 3 0 1 0 0 6 3 3 0 1 0 0-6"
            />
          </svg>
          Location
        </button>
      </div>
    ),
    toggle: () => {
      setProblem("");
      setMenu(!menu);
    },
  };
}

function LiveWave({ stream }: { stream: MediaStream }) {
  const [levels, setLevels] = useState(() => Array<number>(42).fill(2));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let context: AudioContext | undefined, timer: number | undefined;
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      context.createMediaStreamSource(stream).connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      void context.resume().catch(() => setFailed(true));
      timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        let sum = 0;
        for (const sample of data) sum += sample * sample;
        const height = 2 + Math.min(30, Math.sqrt(sum / data.length) * 155);
        setLevels((old) => [...old.slice(1), height]);
      }, 65);
    } catch {
      setFailed(true);
    }
    return () => {
      window.clearInterval(timer);
      void context?.close();
    };
  }, [stream]);
  if (failed) return <small>Audio meter unavailable</small>;
  return (
    <svg
      aria-label="Live microphone level"
      role="img"
      viewBox="0 0 210 34"
      preserveAspectRatio="none"
    >
      {levels.map((h, i) => (
        <rect
          key={i}
          x={i * 5}
          y={(34 - h) / 2}
          width="3"
          height={h}
          rx="1.5"
          fill={h >= 32 ? "#bb4c28" : "#00868a"}
        />
      ))}
    </svg>
  );
}
