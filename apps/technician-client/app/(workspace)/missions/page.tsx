"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { requestApi, type TechnicianRequest } from "../../../src/lib/api/client";
import { LoadingState, ErrorState } from "../../../src/components/feedback";

const labels: Record<string, string> = { ASSIGNED: "ارجاع‌شده", IN_PROGRESS: "در حال انجام", RESOLVED: "حل‌شده", CANCELED: "لغوشده", OPEN: "باز" };
export default function MissionsPage() {
  const query = useQuery({ queryKey: ["missions"], queryFn: () => requestApi.list() });
  if (query.isPending) return <LoadingState />; if (query.isError) return <ErrorState message={query.error.message} retry={() => void query.refetch()} />;
  const active = query.data.items.filter((item) => ["ASSIGNED", "IN_PROGRESS"].includes(item.status)); const completed = query.data.items.filter((item) => ["RESOLVED", "CANCELED"].includes(item.status));
  return <div className="tech-page"><div className="tech-page-heading"><div><span className="tech-eyebrow">کارهای من</span><h1>مأموریت‌ها</h1><p>فهرست زنده از درخواست‌هایی که به شما تخصیص یافته است.</p></div><button className="tech-button secondary" onClick={() => void query.refetch()}>تازه‌سازی</button></div><section className="tech-panel"><div className="tech-panel-head"><div><h2>فعال · {active.length.toLocaleString("fa-IR")}</h2><p>شروع کار یا ادامه مأموریت</p></div></div>{active.length ? <div className="mission-grid">{active.map((item: TechnicianRequest) => <Link key={item.id} href={`/missions/${item.id}`} className="mission-card"><div><span className={`mission-status ${item.status.toLowerCase()}`}>{labels[item.status]}</span><span className={`mission-priority ${item.priority.toLowerCase()}`}>{item.priority}</span></div><h3>{item.title}</h3><p>{item.building}{item.room ? ` · اتاق ${item.room}` : ""}</p><small>{item.description}</small><span className="mission-open">جزئیات و ثبت گزارش ←</span></Link>)}</div> : <div className="tech-empty"><b>مأموریت فعالی ندارید</b><p>درخواست تازه‌ای به شما تخصیص داده نشده است.</p></div>}</section><section className="tech-panel"><div className="tech-panel-head"><div><h2>سوابق تکمیل‌شده · {completed.length.toLocaleString("fa-IR")}</h2><p>درخواست‌های حل‌شده یا لغوشده</p></div></div>{completed.length ? <div className="tech-list">{completed.map((item) => <Link key={item.id} href={`/missions/${item.id}`}><div><b>{item.title}</b><small>{item.building} · {labels[item.status]}</small></div><span>{item.priority}</span></Link>)}</div> : <div className="tech-empty"><b>سابقه‌ای وجود ندارد</b></div>}</section></div>;
}
