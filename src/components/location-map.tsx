"use client";

import "leaflet/dist/leaflet.css";
import { Fragment } from "react";
import { Circle, CircleMarker, MapContainer, Popup, TileLayer, useMap } from "react-leaflet";
import type { Technician } from "@/lib/client/api";

export type MapPoint = { id: string; label: string; latitude: number; longitude: number; accepted: boolean; accuracyM?: number; recordedAt?: string; kind: "request" | "technician" };
function FitPoints({ points }: { points: MapPoint[] }) { const map = useMap(); if (points.length) map.fitBounds(points.map((point) => [point.latitude, point.longitude]), { padding: [28, 28], maxZoom: 16 }); return null; }
export default function LocationMap({ points, technicians = [] }: { points: MapPoint[]; technicians?: Technician[] }) {
  const all = [...points, ...technicians.flatMap((tech) => tech.location ? [{ id: tech.id, label: tech.user.name, latitude: Number(tech.location.latitude), longitude: Number(tech.location.longitude), accepted: true, accuracyM: tech.location.accuracyM, recordedAt: tech.location.recordedAt, kind: "technician" as const }] : [])];
  const center: [number, number] = all.length ? [all[0]!.latitude, all[0]!.longitude] : [35.7, 51.4];
  return <div className="map-frame"><MapContainer center={center} zoom={14} scrollWheelZoom className="location-map"><TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" /><FitPoints points={all} />{all.map((point) => <Fragment key={point.id}>{point.accepted && point.accuracyM != null && point.kind === "technician" && <Circle center={[point.latitude, point.longitude]} radius={Math.max(8, point.accuracyM)} pathOptions={{ color: "#4274dc", fillColor: "#4274dc", fillOpacity: 0.1 }} />}<CircleMarker center={[point.latitude, point.longitude]} radius={point.kind === "request" ? 9 : 7} pathOptions={{ color: point.kind === "request" ? "#d78b22" : "#3777d0", fillColor: point.kind === "request" ? "#f4b545" : "#60a5fa", fillOpacity: 0.9 }}><Popup><b>{point.label}</b><br />{point.kind === "request" ? "محل درخواست" : "موقعیت پذیرفته‌شده تکنسین"}<br />{point.accuracyM !== undefined ? `دقت GPS: ${point.accuracyM} متر` : "مکان درخواست"}<br />{point.recordedAt ? new Date(point.recordedAt).toLocaleString("fa-IR") : ""}<br />{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}</Popup></CircleMarker></Fragment>)}</MapContainer></div>;
}
