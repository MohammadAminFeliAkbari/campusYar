"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, ClipboardList, Gauge, LogOut, Menu, RadioTower, RefreshCw, X } from "lucide-react";
import { authApi, type UserRole } from "../lib/api/client";

const navigation = [
  { href: "/dashboard", title: "داشبورد", icon: Gauge },
  { href: "/missions", title: "مأموریت‌ها", icon: ClipboardList },
  { href: "/sensor", title: "شبیه‌ساز حسگر", icon: Activity },
  { href: "/telemetry", title: "تله‌متری", icon: RadioTower },
  { href: "/offline", title: "صف آفلاین", icon: RefreshCw },
];
const roleTitle: Record<UserRole, string> = { REPORTER: "گزارشگر", TECHNICIAN: "تکنسین", SUPERVISOR: "سرپرست" };

export default function TechnicianShell({ children }: { children: ReactNode }) {
  const router = useRouter(); const pathname = usePathname(); const client = useQueryClient(); const [open, setOpen] = useState(false); const [online, setOnline] = useState(true);
  const session = useQuery({ queryKey: ["session"], queryFn: authApi.me, retry: false });
  const logout = useMutation({ mutationFn: authApi.logout, onSettled: async () => { client.clear(); router.replace("/login"); } });
  useEffect(() => { if (session.isError) router.replace("/login"); }, [session.isError, router]);
  useEffect(() => { const update = () => setOnline(navigator.onLine); update(); window.addEventListener("online", update); window.addEventListener("offline", update); const unauthorized = () => { client.clear(); router.replace("/login"); }; window.addEventListener("technician:unauthorized", unauthorized); return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); window.removeEventListener("technician:unauthorized", unauthorized); }; }, [client, router]);
  if (session.isPending || !session.data?.user) return <main className="tech-loading" role="status">در حال بررسی نشست…</main>;
  const user = session.data.user;
  if (user.role !== "TECHNICIAN") return <main className="tech-loading" role="alert">این برنامه برای حساب تکنسین است. <button onClick={() => logout.mutate()}>خروج از حساب</button></main>;
  const active = navigation.find((item) => pathname === item.href || pathname.startsWith(item.href + "/"));
  return <main className="tech-app" dir="rtl"><button className="tech-menu-button" aria-label="منو" onClick={() => setOpen((value) => !value)}>{open ? <X size={20} /> : <Menu size={20} />}</button>{open && <button className="tech-overlay" aria-label="بستن منو" onClick={() => setOpen(false)} />}
    <aside className={`tech-sidebar ${open ? "open" : ""}`}><Link href="/dashboard" className="tech-brand"><span>ی</span><div><b>پردیس‌یار</b><small>اپلیکیشن تکنسین</small></div></Link><nav aria-label="منوی تکنسین">{navigation.map(({ href, title, icon: Icon }) => <Link key={href} href={href} onClick={() => setOpen(false)} className={`tech-nav-link ${active?.href === href ? "active" : ""}`}><Icon size={18} />{title}</Link>)}</nav><div className="tech-user"><div className="tech-avatar">{user.name.slice(0, 1)}</div><div><b>{user.name}</b><small>{roleTitle[user.role]}</small></div><button aria-label="خروج" title="خروج" onClick={() => logout.mutate()} disabled={logout.isPending}><LogOut size={17} /></button></div></aside>
    <section className="tech-main"><header className="tech-topbar"><div><small>فضای کاری</small><span>/</span><b>{active?.title ?? "تکنسین"}</b></div><div className={`tech-network ${online ? "online" : "offline"}`}><i />{online ? "متصل" : "آفلاین"}</div></header><div className="tech-content">{children}</div></section>
  </main>;
}
