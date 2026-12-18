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

function MapPreview({ point, message }: { point: Pin; message?: string }) {
  const [src, setSrc] = useState("");
  const [fallback, setFallback] = useState(false);
  const [external, setExternal] = useState(false);
  const { lat, lng } = point;
  useEffect(() => {
    const ctrl = new AbortController();
    let url = "";
    setSrc("");
    setFallback(false);
    setExternal(false);
    const timer = setTimeout(async () => {
      try {
        const result = await fetch("/api/chat-map", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Support-Surface": surface(),
          },
          body: JSON.stringify(message ? { message } : { draft: point }),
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
    }, 400);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [message, lat, lng]);
  return (
    <div className="location-preview">
      {src && (
        <div className="map-pin">
          <img src={src} alt="Map of the shared point" />
          <span aria-hidden="true">●</span>
        </div>
      )}
      <strong>{point.title || "Shared location"}</strong>
      {fallback &&
        (external ? (
          <iframe
            title="Shared point on OpenStreetMap"
            loading="lazy"
            referrerPolicy="no-referrer"
            src={
              "https://www.openstreetmap.org/export/embed.html?layer=mapnik&bbox=" +
              encodeURIComponent(
                [lng - 0.005, lat - 0.003, lng + 0.005, lat + 0.003].join(","),
              ) +
              "&marker=" +
              encodeURIComponent(lat + "," + lng)
            }
          />
        ) : (
          <button type="button" onClick={() => setExternal(true)}>
            Preview pin with OpenStreetMap ↗
          </button>
        ))}
      <small>
        {lat.toFixed(5)}, {lng.toFixed(5)} ·{" "}
        {point.accuracy === null
          ? "Manual pin"
          : "±" + Math.round(point.accuracy) + " m"}{" "}
        ·{" "}
        {new Date(point.captured).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })}
      </small>
      <a
        target="_blank"
        rel="noopener noreferrer"
        href={
          "https://www.google.com/maps/search/?api=1&query=" + lat + "%2C" + lng
        }
      >
        Open in Google Maps ↗
      </a>
    </div>
  );
}

export function ChatMedia({
  content: c,
  message,
}: {
  content: Content;
  message: string;
}) {
  const playback = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState(1);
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
        <div className="voice">
          <img loading="lazy" alt="Audio waveform" src={url(id, true)} />
          <audio
            ref={playback}
            controls
            preload="metadata"
            src={url(id)}
            onPlay={(e) =>
              document.querySelectorAll("audio").forEach((other) => {
                if (other !== e.currentTarget) other.pause();
              })
            }
          />
          <button
            type="button"
            aria-label="Change playback speed"
            onClick={() => {
              const value = speed === 1 ? 1.5 : 1;
              if (playback.current) playback.current.playbackRate = value;
              setSpeed(value);
            }}
          >
            {speed}×
          </button>
        </div>
      )}
      {c.caption && <div>{c.caption}</div>}
    </div>
  );
}

type Selected = { file: File; url: string; id?: string; uploaded?: boolean };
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
  const [files, setFiles] = useState<Selected[]>([]),
    [title, setTitle] = useState(""),
    [coords, setCoords] = useState(["", ""]);
  const [fix, setFix] = useState<{ accuracy: number | null; captured: string }>(
    { accuracy: null, captured: "" },
  );
  const [status, setStatus] = useState(""),
    [problem, setProblem] = useState(""),
    [menu, setMenu] = useState(false);
  const [recording, setRecording] = useState(false),
    [elapsed, setElapsed] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null),
    urls = useRef(new Set<string>()),
    generation = useRef(0),
    job = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  function stop() {
    const r = recorder.current;
    if (r && r.state !== "inactive") r.stop();
    r?.stream.getTracks().forEach((t) => t.stop());
    recorder.current = null;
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
    setTitle("");
    setCoords(["", ""]);
    setMode(null);
    setProblem("");
    setStatus("");
    setMenu(false);
    setRecording(false);
  }
  function add(incoming: File[], kind: FileKind) {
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
      return { file, url };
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
        add(
          [new File(chunks, "voice", { type: r.mimeType.split(";")[0] })],
          "audio",
        );
      };
      r.start();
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
    setStatus("Finding location…");
    const current = ++generation.current;
    const failed = () => {
      if (current === generation.current) {
        setStatus("");
        setProblem("Location unavailable. Enter coordinates manually.");
      }
    };
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (current === generation.current) {
          setCoords([String(p.coords.latitude), String(p.coords.longitude)]);
          setFix({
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
  const [lat, lng] = coords.map(Number);
  const point =
    coords.every((s) => s.trim()) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
      ? { lat, lng, title: title.trim() || "Shared location", ...fix }
      : null;
  const canSend = mode === "location" ? !!point : files.length > 0;
  async function prepare(caption: string): Promise<Content> {
    if (!mode || !canSend) throw Error("Complete the preview first.");
    if (mode === "location") return { type: mode, pin: point! };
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
      return { type: mode, ids, caption: caption.trim() };
    } finally {
      setStatus("");
    }
  }
  function choose(kind: FileKind) {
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
        {menu && (
          <div className="attach-menu">
            <button type="button" onClick={locate}>
              Location
            </button>
            <button type="button" onClick={() => choose("photo")}>
              Photos
            </button>
            <button type="button" onClick={() => choose("video")}>
              Video
            </button>
            <button type="button" onClick={() => choose("audio")}>
              Audio file
            </button>
            <button type="button" onClick={record}>
              Record voice
            </button>
            <small>
              Up to 5 photos · 10 MB each. Video · 60 sec, 50 MB. Audio · 3 min,
              10 MB. Sent attachments and pins are kept indefinitely by default.
            </small>
          </div>
        )}
        {mode && (
          <div className="attachment-draft">
            <div>
              <b>{item.vin_no || "General support"}</b> ·{" "}
              {mode === "location" ? "One-time location" : "Attachment preview"}{" "}
              <button type="button" onClick={clear} disabled={busy && !status}>
                Cancel
              </button>
            </div>
            {mode === "location" ? (
              <>
                <input
                  aria-label="Location title"
                  maxLength={80}
                  placeholder="Title, e.g. North gate"
                  value={title}
                  disabled={busy}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <div className="coord">
                  {coords.map((s, i) => (
                    <input
                      key={i}
                      type="number"
                      step="any"
                      disabled={busy}
                      placeholder={i ? "Longitude" : "Latitude"}
                      aria-label={i ? "Longitude" : "Latitude"}
                      value={s}
                      onChange={(e) => {
                        generation.current++;
                        setStatus("");
                        setProblem("");
                        setCoords(
                          coords.map((v, j) => (j === i ? e.target.value : v)),
                        );
                        setFix({
                          accuracy: null,
                          captured: new Date().toISOString(),
                        });
                      }}
                    />
                  ))}
                </div>
                {point && <MapPreview point={point} />}
                <small>
                  One-time pin. Opening an external map shares this point with
                  the map provider.
                </small>
              </>
            ) : (
              <>
                {recording ? (
                  <button type="button" onClick={stop}>
                    Stop recording · {Math.floor(elapsed / 60)}:
                    {String(elapsed % 60).padStart(2, "0")}
                  </button>
                ) : (
                  <div className="draft-files">
                    {files.map((f) => (
                      <div key={f.url}>
                        {mode === "photo" ? (
                          <img src={f.url} alt="Photo preview" />
                        ) : mode === "video" ? (
                          <video playsInline controls src={f.url} />
                        ) : (
                          <audio controls src={f.url} />
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (files.length === 1) return clear();
                            URL.revokeObjectURL(f.url);
                            urls.current.delete(f.url);
                            setFiles(files.filter((v) => v !== f));
                            setProblem("");
                          }}
                        >
                          Remove · {(f.file.size / 1e6).toFixed(1)} MB
                        </button>
                      </div>
                    ))}
                    {((mode === "photo" && files.length < 5) ||
                      !files.length) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => choose(mode)}
                      >
                        Choose {mode}
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
            {status && <small role="status">{status}</small>}
          </div>
        )}
        {problem && <small role="alert">{problem}</small>}
      </div>
    );
  }
  return {
    mode,
    canSend,
    clear,
    controls,
    prepare,
    menu,
    toggle: () => {
      setProblem("");
      setMenu(!menu);
    },
  };
}
