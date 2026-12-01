"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, RefreshCw, Users } from "lucide-react";
import { technicianApi } from "@/lib/client/api";
import { dateLabel, EmptyState, ErrorState, LoadingState } from "@/components/portal-ui";

const LocationMap = dynamic(() => import("@/components/location-map"), { ssr: false, loading: () => <div className="map-loading">در حال بارگذاری نقشه…</div> });
const freshnessMs = 30 * 60_000;

export default function TechniciansPage() {
  const queryClient = useQueryClient(); const [now, setNow] = useState(0);
  useEffect(() => { const timer = window.setTimeout(() => setNow(Date.now()), 0); return () => window.clearTimeout(timer); }, []);
  const query = useQuery({ queryKey: ["technicians"], queryFn: technicianApi.list });
  const availability = useMutation({ mutationFn: ({ id, next }: { id: string; next: boolean }) => technicianApi.setAvailability(id, next), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["technicians"] }) });
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  const points = query.data.flatMap((tech) => tech.location ? [{ id: tech.id, label: tech.user.name, latitude: Number(tech.location.latitude), longitude: Number(tech.location.longitude), accepted: true, accuracyM: tech.location.accuracyM, recordedAt: tech.location.recordedAt, kind: "technician" as const }] : []);
  return <div className="page-stack"><div className="page-heading"><div><span className="eyebrow">سرپرستی</span><h1>مدیریت تکنسین‌ها</h1><p>ظرفیت، مهارت و تازگی آخرین مکان پذیرفته‌شده را بررسی کنید.</p></div><button className="button secondary" onClick={() => { setNow(Date.now()); void query.refetch(); }}><RefreshCw size={16} />تازه‌سازی</button></div>
    <section className="metric-strip"><div><span>تعداد تکنسین‌ها</span><strong>{query.data.length.toLocaleString("fa-IR")}</strong></div><div><span>آماده‌به‌کار</span><strong>{query.data.filter((tech) => tech.isAvailable).length.toLocaleString("fa-IR")}</strong></div><div><span>در ظرفیت کامل</span><strong>{query.data.filter((tech) => (tech._count?.assignments ?? 0) >= 3).length.toLocaleString("fa-IR")}</strong></div><div><span>موقعیت قدیمی یا مفقود</span><strong>{query.data.filter((tech) => !tech.location || now - new Date(tech.location.recordedAt).getTime() > freshnessMs).length.toLocaleString("fa-IR")}</strong></div></section>
    <section className="panel"><div className="panel-title"><div><h2>نقشه موقعیت‌های پذیرفته‌شده</h2><p>موقعیت‌های ردشده در API به این فهرست راه ندارند.</p></div><span>{points.length} موقعیت</span></div>{points.length ? <LocationMap points={[]} technicians={query.data} /> : <EmptyState title="موقعیت پذیرفته‌شده‌ای موجود نیست" body="پس از ارسال داده معتبر از اپ تکنسین، مکان روی نقشه ظاهر می‌شود." />}</section>
    <section className="panel"><div className="panel-title"><div><h2>فهرست تکنسین‌ها</h2><p>بار کاری فعال، وضعیت دسترسی و کیفیت مکان</p></div><Users size={19} /></div>{query.data.length ? <div className="tech-table-wrap"><table className="data-table"><thead><tr><th>تکنسین</th><th>وضعیت</th><th>بار فعال</th><th>مهارت‌ها</th><th>مکان / دقت</th><th>ثبت مکان</th><th>هشدار</th><th></th></tr></thead><tbody>{query.data.map((tech) => { const age = tech.location ? now - new Date(tech.location.recordedAt).getTime() : null; const stale = age === null || age > freshnessMs; const poor = !!tech.location && tech.location.accuracyM > 100; const full = (tech._count?.assignments ?? 0) >= 3; return <tr key={tech.id}><td><Link href={`/technicians/${tech.id}`} className="request-title">{tech.user.name}</Link><small className="sub-cell" dir="ltr">{tech.user.email}</small></td><td><button className={`availability-toggle ${tech.isAvailable ? "enabled" : "disabled"}`} onClick={() => availability.mutate({ id: tech.id, next: !tech.isAvailable })} disabled={availability.isPending}>{tech.isAvailable ? "آماده" : "غیرفعال"}</button></td><td className={full ? "critical-text" : ""}>{tech._count?.assignments ?? 0} / ۳</td><td>{tech.skills.map((skill) => skill.skill.name).join("، ") || "—"}</td><td>{tech.location ? <span dir="ltr">{Number(tech.location.latitude).toFixed(4)}, {Number(tech.location.longitude).toFixed(4)} · {tech.location.accuracyM}m</span> : "مفقود"}</td><td>{tech.location ? dateLabel(tech.location.recordedAt) : "—"}</td><td>{[stale && "مکان قدیمی/مفقود", poor && "GPS کم‌دقت", full && "ظرفیت تکمیل"].filter(Boolean).join(" · ") || "—"}</td><td><Link className="button secondary small-button" href={`/technicians/${tech.id}`}><MapPin size={14} />جزئیات</Link></td></tr>; })}</tbody></table></div> : <EmptyState title="تکنسینی ثبت نشده است" body="پروفایل تکنسین پس از ساخت حساب و تخصیص پروفایل نمایش داده می‌شود." />}</section>
  </div>;
}
