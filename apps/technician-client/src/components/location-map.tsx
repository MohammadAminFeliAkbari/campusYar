"use client";
import "leaflet/dist/leaflet.css";
import { Fragment } from "react";
import { Circle, CircleMarker, MapContainer, Popup, TileLayer } from "react-leaflet";
export default function LocationMap({ points }: { points: Array<{ id: string; label: string; latitude: number; longitude: number; accuracyM?: number; recordedAt?: string }> }) {
  if (!points.length) return null;
  const first = points[0]!;
  return <div className="tech-map"><MapContainer center={[first.latitude, first.longitude]} zoom={15} scrollWheelZoom className="tech-leaflet-map"><TileLayer attribution='&copy; OpenStreetMap' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />{points.map((point) => <Fragment key={point.id}><Circle center={[point.latitude, point.longitude]} radius={Math.max(8, point.accuracyM ?? 8)} pathOptions={{ color: "#5182d8", fillColor: "#5182d8", fillOpacity: 0.1 }} /><CircleMarker center={[point.latitude, point.longitude]} radius={8} pathOptions={{ color: "#1f61b0", fillColor: "#58a1ed", fillOpacity: 0.9 }}><Popup><b>{point.label}</b><br />دقت GPS: {point.accuracyM ?? "—"} متر<br />{point.recordedAt ? new Date(point.recordedAt).toLocaleString("fa-IR") : ""}<br />{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}</Popup></CircleMarker></Fragment>)}</MapContainer></div>;
}
