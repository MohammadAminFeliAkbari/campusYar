"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Bell, Building2, ClipboardList, LayoutDashboard, LogOut, MapPinned, Menu, Plus, ShieldCheck, Users, X } from "lucide-react";
import { authApi, type Role } from "@/lib/client/api";

const roleName: Record<Role, string> = { REPORTER: "گزارشگر", TECHNICIAN: "تکنسین", SUPERVISOR: "سرپرست" };
const links = [
  { href: "/dashboard", label: "داشبورد", icon: LayoutDashboard, roles: ["REPORTER", "TECHNICIAN", "SUPERVISOR"] },
  { href: "/requests", label: "درخواست‌ها", icon: ClipboardList, roles: ["REPORTER", "TECHNICIAN", "SUPERVISOR"] },
  { href: "/requests/new", label: "ثبت درخواست", icon: Plus, roles: ["REPORTER", "SUPERVISOR"] },
  { href: "/technicians", label: "تکنسین‌ها", icon: Users, roles: ["SUPERVISOR"] },
  { href: "/statistics", label: "آمار و گزارش‌ها", icon: Activity, roles: ["SUPERVISOR"] },
  { href: "http://localhost:3001/dashboard", label: "اپلیکیشن تکنسین", icon: MapPinned, roles: ["TECHNICIAN", "SUPERVISOR"], external: true },
];

export default function PortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname(); const router = useRouter(); const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const session = useQuery({ queryKey: ["session"], queryFn: authApi.me, retry: false });
  const logout = useMutation({ mutationFn: authApi.logout, onSettled: async () => { queryClient.clear(); router.replace("/login"); } });
  useEffect(() => { if (session.isError) router.replace("/login"); }, [session.isError, router]);
  useEffect(() => { const onUnauthorized = () => { queryClient.clear(); router.replace("/login"); }; window.addEventListener("campusyar:unauthorized", onUnauthorized); return () => window.removeEventListener("campusyar:unauthorized", onUnauthorized); }, [queryClient, router]);
  if (session.isPending || !session.data?.user) return <main className="auth-screen"><div className="loading-card" role="status">در حال بررسی نشست کاربری…</div></main>;
  const user = session.data.user;
  const nav = links.filter((item) => item.roles.includes(user.role));
  const active = nav.find((item) => pathname === item.href || pathname.startsWith(item.href + "/"));
  return <main className="portal-shell" dir="rtl">
    <button className="mobile-menu-trigger" aria-label={mobileOpen ? "بستن منو" : "بازکردن منو"} onClick={() => setMobileOpen((value) => !value)}>{mobileOpen ? <X size={20} /> : <Menu size={20} />}</button>
    {mobileOpen && <button className="mobile-overlay" aria-label="بستن منو" onClick={() => setMobileOpen(false)} />}
    <aside className={`portal-sidebar ${mobileOpen ? "is-open" : ""}`}>
      <Link href="/dashboard" className="brand"><span className="brand-mark small">ی</span><span><b>CampusYar</b><small>مدیریت نگهداشت دانشگاه</small></span></Link>
      <div className="nav-caption">فضای کاری</div><nav aria-label="منوی اصلی">{nav.map(({ href, label, icon: Icon, external }) => external ? <a key={href} href={href} className="nav-item"><Icon size={18} />{label}</a> : <Link key={href} href={href} onClick={() => setMobileOpen(false)} className={`nav-item ${active?.href === href ? "selected" : ""}`}><Icon size={18} />{label}</Link>)}</nav>
      <div className="sidebar-bottom"><a className="help-box" href="/docs"><ShieldCheck size={18} /><b>مستندات و راهنما</b><small>مرجع API و روش اتصال</small><span>بازکردن Swagger ←</span></a><div className="profile"><div className="avatar">{user.name.slice(0, 1)}</div><span className="profile-text"><b>{user.name}</b><small>{roleName[user.role]} · {user.email}</small></span><button aria-label="خروج از حساب" className="logout" disabled={logout.isPending} onClick={() => logout.mutate()}><LogOut size={18} /></button></div></div>
    </aside>
    <section className="portal-main"><header className="portal-topbar"><div><span className="breadcrumb">فضای کاری</span><span className="crumb-sep">/</span><b>{active?.label ?? "جزئیات"}</b></div><div className="top-actions"><Link className="notification-link" href="/requests?status=OPEN" aria-label="درخواست‌های باز"><Bell size={18} /><span>درخواست‌ها</span></Link><span className="session-role"><Building2 size={15} />{roleName[user.role]}</span><div className="avatar mini">{user.name.slice(0, 1)}</div></div></header><div className="portal-content">{children}<footer className="portal-footer">CampusYar · سامانه مدیریت نگهداشت دانشگاه <span>نسخه ۱.۰</span></footer></div></section>
  </main>;
}
