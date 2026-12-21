import { useEffect, useRef, useState } from "react";
import type { Pin } from "../chat/content";
import type { Map as LeafletMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";

type Props = {
  point: Pin | null;
  onPick?: (pin: Pin) => void;
  disabled?: boolean;
};

export function LocationMap({ point, onPick, disabled }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<LeafletMap | null>(null);
  const [failed, setFailed] = useState(false);
  const interactive = !!onPick;
  const lat = point?.lat,
    lng = point?.lng;
  const gps = point?.accuracy != null;

  useEffect(() => {
    const el = host.current!;
    let disposed = false;
    let instance: LeafletMap | undefined;
    let observer: ResizeObserver | undefined;
    import("leaflet")
      .then((L) => {
        if (disposed) return;
        instance = L.map(el, {
          zoomControl: interactive,
          dragging: interactive,
          keyboard: interactive,
          doubleClickZoom: interactive,
          touchZoom: interactive,
          boxZoom: false,
          scrollWheelZoom: false,
          maxZoom: 19,
          minZoom: 2,
        });
        instance.attributionControl.setPrefix(false);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
          maxZoom: 19,
        })
          .on("tileerror", () => setFailed(true))
          .on("tileload", () => setFailed(false))
          .addTo(instance);
        // Start at city scale without selecting or sending a default pin.
        if (interactive) instance.setView([13.0827, 80.2707], 11);
        observer = new ResizeObserver(() => instance?.invalidateSize());
        observer.observe(el);
        setMap(instance);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      observer?.disconnect();
      instance?.remove();
    };
  }, [interactive]);

  useEffect(() => {
    if (!map || lat == null || lng == null) return;
    let marker: Marker | undefined;
    let cancelled = false;
    if (!interactive || gps) map.setView([lat, lng], 16, { animate: false });
    import("leaflet").then((L) => {
      if (cancelled) return;
      marker = L.marker([lat, lng], {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "location-marker",
          iconSize: [24, 24],
          iconAnchor: [12, 28],
        }),
      }).addTo(map);
    });
    return () => {
      cancelled = true;
      marker?.remove();
    };
  }, [map, lat, lng, gps, interactive]);

  function pick(position: { lat: number; lng: number }) {
    if (!disabled)
      onPick?.({
        lat: position.lat,
        lng: position.lng,
        title: "Pinned location",
        accuracy: null,
        captured: new Date().toISOString(),
      });
  }
  useEffect(() => {
    if (!map || !interactive || disabled) return;
    const click = (e: import("leaflet").LeafletMouseEvent) =>
      pick(e.latlng.wrap());
    map.on("click", click);
    return () => {
      map.off("click", click);
    };
  }, [map, interactive, disabled, onPick]);

  return (
    <div className="location-map">
      <div
        ref={host}
        className="map-canvas"
        role="region"
        aria-label={
          interactive
            ? "Choose location. Pan with arrow keys and press Enter to place a pin."
            : "Shared location map"
        }
        onKeyDown={(e) => {
          if (
            interactive &&
            map &&
            e.key === "Enter" &&
            e.target === e.currentTarget
          ) {
            e.preventDefault();
            pick(map.getCenter().wrap());
          }
        }}
      />
      {failed && <span className="map-error">Map unavailable</span>}
    </div>
  );
}
