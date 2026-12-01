"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, ArrowLeft, BriefcaseBusiness, CheckCircle2, Clock3, Plus, Users } from "lucide-react";
import { authApi, requestApi, statisticsApi, type MaintenanceRequest, type RequestStatus } from "@/lib/client/api";
import { dateLabel, EmptyState, ErrorState, LoadingState, MetricCard, RequestTable } from "@/components/portal-ui";

const statusNames: Record<RequestStatus, string> = { OPEN: "باز", ASSIGNED: "ارجاع‌شده", IN_PROGRESS: "در حال انجام", RESOLVED: "حل‌شده", CANCELED: "لغوشده" };
const statusColors: Record<RequestStatus, string> = { OPEN: "#d79b25", ASSIGNED: "#5679d5", IN_PROGRESS: "#28956c", RESOLVED: "#66a98b", CANCELED: "#cf6565" };

export default function DashboardPage() {
  const session = useQuery({ queryKey: ["session"], queryFn: authApi.me, retry: false }); const user = session.data?.user;
  const recent = useQuery({ queryKey: ["requests", "recent", user?.role], queryFn: () => requestApi.list(new URLSearchParams({ page: "1", pageSize: "8", sortBy: "createdAt", sortOrder: "desc" })), enabled: !!user });
  const overview = useQuery({ queryKey: ["statistics", "overview"], queryFn: statisticsApi.overview, enabled: user?.role === "SUPERVISOR" });
  const reporterTotals = useQuery({ queryKey: ["reporter-totals", user?.id], enabled: user?.role === "REPORTER", queryFn: async () => {
    const statuses: RequestStatus[] = ["OPEN", "ASSIGNED", "IN_PROGRESS", "RESOLVED", "CANCELED"];
    const results = await Promise.all(statuses.map(async (status) => [status, (await requestApi.list(new URLSearchParams({ page: "1", pageSize: "1", status }))).total] as const));
    const all = await requestApi.list(new URLSearchParams({ page: "1", pageSize: "1" }));
    return { total: all.total, byStatus: Object.fromEntries(results) as Record<RequestStatus, number> };
  } });
  const rows = useMemo(() => recent.data?.items ?? [], [recent.data?.items]);
  const technicianTotals = useMemo(() => ({
    total: recent.data?.total,
    byStatus: Object.fromEntries((Object.keys(statusNames) as RequestStatus[]).map((status) => [status, rows.filter((item) => item.status === status).length])) as Record<RequestStatus, number>,
  }), [recent.data?.total, rows]);
  const metrics = useMemo(() => user?.role === "SUPERVISOR" ? [
    ["کل درخواست‌ها", overview.data?.totalRequests, <BriefcaseBusiness key="metric" size={19} />, "ثبت‌شده در سامانه"],
    ["در انتظار ارجاع", overview.data?.totalOpenRequests, <Clock3 key="metric" size={19} />, "وضعیت باز"],
    ["در حال انجام", overview.data?.totalInProgressRequests, <Activity key="metric" size={19} />, "مأموریت فعال"],
    ["تکنسین‌های آماده", overview.data?.availableTechnicians, <Users key="metric" size={19} />, `${overview.data?.activeTechnicians ?? 0} تکنسین فعال`],
    ["حل‌شده", overview.data?.totalResolvedRequests, <CheckCircle2 key="metric" size={19} />, "تکمیل مأموریت"],
    ["تکنسین‌های پُرظرفیت", overview.data?.techniciansAtCapacity, <Users key="metric" size={19} />, "۳ مأموریت یا بیشتر"],
  ] : user?.role === "TECHNICIAN" ? [
    ["مأموریت‌های قابل مشاهده", technicianTotals.total, <BriefcaseBusiness key="metric" size={19} />, "مأموریت‌های تخصیص‌یافته"],
    ["ارجاع‌شده", technicianTotals.byStatus.ASSIGNED, <Clock3 key="metric" size={19} />, "آماده شروع"],
    ["در حال انجام", technicianTotals.byStatus.IN_PROGRESS, <Activity key="metric" size={19} />, "مأموریت فعال"],
    ["حل‌شده", technicianTotals.byStatus.RESOLVED, <CheckCircle2 key="metric" size={19} />, "تکمیل‌شده"],
  ] : [
    ["کل درخواست‌ها", reporterTotals.data?.total ?? recent.data?.total, <BriefcaseBusiness key="metric" size={19} />, "درخواست‌های ثبت‌شده"],
    ["باز", reporterTotals.data?.byStatus.OPEN, <Clock3 key="metric" size={19} />, "در انتظار رسیدگی"],
    ["ارجاع‌شده", reporterTotals.data?.byStatus.ASSIGNED, <Users key="metric" size={19} />, "تخصیص‌یافته به تکنسین"],
    ["حل‌شده", reporterTotals.data?.byStatus.RESOLVED, <CheckCircle2 key="metric" size={19} />, "تکمیل‌شده"],
  ], [user?.role, overview.data, reporterTotals.data, recent.data?.total, technicianTotals]);

  if (!user || recent.isPending) return <LoadingState />;
  if (recent.isError) return <ErrorState error={recent.error} retry={() => void recent.refetch()} />;
  const stats = overview.data;
  const pieData = stats ? (Object.entries(stats.requestsByStatus) as Array<[RequestStatus, number]>).map(([name, value]) => ({ name: statusNames[name], value, color: statusColors[name] })) : [];
  const buildingData = stats ? Object.entries(stats.requestsByBuilding).map(([building, count]) => ({ building, requests: count })).slice(0, 8) : [];
  const activityRows = rows.slice(0, 5);
  return <div className="page-stack">
    <div className="page-heading"><div><span className="eyebrow">نمای کلی</span><h1>{user.role === "SUPERVISOR" ? `سلام ${user.name.split(" ")[0]}` : user.role === "TECHNICIAN" ? "داشبورد مأموریت‌های من" : "داشبورد درخواست‌های من"}</h1><p>وضعیت نگهداشت و آخرین فعالیت‌های دانشگاه را دنبال کنید.</p></div>{["REPORTER", "SUPERVISOR"].includes(user.role) && <Link href="/requests/new" className="button primary"><Plus size={17} />ثبت درخواست جدید</Link>}</div>
    {user.role === "SUPERVISOR" && overview.isError && <ErrorState error={overview.error} retry={() => void overview.refetch()} />}
    <section className="metric-grid">{metrics.map(([title, value, icon, hint]) => <MetricCard key={String(title)} title={String(title)} value={value === undefined ? "—" : Number(value).toLocaleString("fa-IR")} icon={icon as React.ReactNode} hint={String(hint)} />)}</section>
    {user.role === "SUPERVISOR" && stats && <section className="chart-grid"><article className="panel"><div className="panel-title"><div><h2>درخواست‌ها بر اساس وضعیت</h2><p>توزیع فعلی درخواست‌های ثبت‌شده</p></div><span className="cache-tag">داده {stats.cache === "HIT" ? "ذخیره‌شده" : "تازه"}</span></div>{pieData.every((item) => item.value === 0) ? <EmptyState title="داده‌ای برای نمودار نیست" body="پس از ثبت درخواست، توزیع وضعیت نمایش داده می‌شود." /> : <div className="chart-area"><ResponsiveContainer width="100%" height={250}><PieChart><Pie data={pieData} dataKey="value" nameKey="name" innerRadius={68} outerRadius={98} paddingAngle={3}>{pieData.map((item) => <Cell key={item.name} fill={item.color} />)}</Pie><Tooltip formatter={(value) => Number(value).toLocaleString("fa-IR")} /></PieChart></ResponsiveContainer><div className="chart-legend">{pieData.map((item) => <div key={item.name}><i style={{ background: item.color }} />{item.name}<b>{item.value.toLocaleString("fa-IR")}</b></div>)}</div></div>}</article>
      <article className="panel"><div className="panel-title"><div><h2>درخواست‌ها بر اساس ساختمان</h2><p>ساختمان‌های دارای بیشترین درخواست</p></div></div>{buildingData.length === 0 ? <EmptyState title="داده‌ای برای نمودار نیست" body="ساختمان‌ها بعد از ثبت درخواست نمایش داده می‌شوند." /> : <ResponsiveContainer width="100%" height={280}><BarChart data={buildingData} margin={{ left: 2, right: 12, top: 10, bottom: 36 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="building" angle={-22} textAnchor="end" interval={0} height={58} tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="requests" name="درخواست" fill="#4775df" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer>}</article></section>}
    {user.role === "SUPERVISOR" && stats && <section className="metric-strip"><div><span>میانگین زمان حل</span><strong>{stats.averageResolutionTimeMs == null ? "—" : `${(stats.averageResolutionTimeMs / 3_600_000).toLocaleString("fa-IR", { maximumFractionDigits: 1 })} ساعت`}</strong></div><div><span>ارجاع‌شده</span><strong>{stats.totalAssignedRequests.toLocaleString("fa-IR")}</strong></div><div><span>لغوشده</span><strong>{stats.totalCanceledRequests.toLocaleString("fa-IR")}</strong></div><div><span>میانگین دقت زمانی</span><strong>بر پایه زمان ثبت و حل</strong></div></section>}
    <section className="panel"><div className="panel-title"><div><h2>{user.role === "TECHNICIAN" ? "مأموریت‌های اخیر" : "درخواست‌های اخیر"}</h2><p>{recent.data.total.toLocaleString("fa-IR")} مورد قابل مشاهده</p></div><Link href="/requests" className="subtle-link">مشاهده همه <ArrowLeft size={15} /></Link></div><RequestTable rows={activityRows} role={user.role} onStatus={async (row, status) => { await requestApi.updateStatus(row.id, status, row.version); await recent.refetch(); }} onAssign={async (row) => { await requestApi.assign(row.id); await Promise.all([recent.refetch(), overview.refetch()]); }} /></section>
    <section className="panel activity-panel"><div className="panel-title"><div><h2>آخرین به‌روزرسانی‌ها</h2><p>بر اساس زمان تغییر از API درخواست‌ها</p></div></div>{activityRows.length ? <ul>{activityRows.map((row: MaintenanceRequest) => <li key={row.id}><span className="activity-marker" /><div><Link href={`/requests/${row.id}`}>{row.title}</Link><small>{row.building} · {statusNames[row.status]}</small></div><time>{dateLabel(row.updatedAt)}</time></li>)}</ul> : <EmptyState title="فعالیتی ثبت نشده" body="درخواست جدیدی برای پیگیری وجود ندارد." />}</section>
  </div>;
}
