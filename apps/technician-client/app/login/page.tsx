"use client";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { authApi, type TechnicianUser } from "../../src/lib/api/client";
import { cacheTechnicianProfile } from "../../src/lib/offline/session";

const schema = z.object({ email: z.email("ایمیل معتبر وارد کنید."), password: z.string().min(1, "گذرواژه الزامی است.") });
type Credentials = z.infer<typeof schema>;
export default function TechnicianLoginPage() {
  const router = useRouter(); const queryClient = useQueryClient(); const form = useForm<Credentials>({ resolver: zodResolver(schema) });
  const login = useMutation({ mutationFn: async (data: Credentials) => { const result = await authApi.login(data); const current = await authApi.me(); await cacheTechnicianProfile(current.user); return { ...result, user: current.user }; }, onSuccess: ({ user }) => { if (user.role !== "TECHNICIAN") return; queryClient.setQueryData(["session"], { user: user as TechnicianUser }); router.replace("/dashboard"); } });
  return <main className="tech-login" dir="rtl"><form className="tech-login-card" onSubmit={form.handleSubmit((value) => login.mutate(value))} noValidate><Link href="/" className="tech-brand"><span>ی</span><div><b>پردیس‌یار</b><small>ورود تکنسین</small></div></Link><h1>ورود به حساب تکنسین</h1><p>برای مشاهده مأموریت‌ها و همگام‌سازی داده‌ها وارد شوید.</p><label>ایمیل<input type="email" autoComplete="username" dir="ltr" {...form.register("email")} />{form.formState.errors.email && <small className="tech-field-error">{form.formState.errors.email.message}</small>}</label><label>گذرواژه<input type="password" autoComplete="current-password" dir="ltr" {...form.register("password")} />{form.formState.errors.password && <small className="tech-field-error">{form.formState.errors.password.message}</small>}</label>{login.error && <div className="tech-error" role="alert">{login.error.message}</div>}{login.data?.user.role !== undefined && login.data.user.role !== "TECHNICIAN" && <div className="tech-error">این حساب نقش تکنسین ندارد.</div>}<button disabled={login.isPending}>{login.isPending ? "در حال ورود…" : "ورود"}</button><small>نشست امن از طریق کوکی HTTP-only؛ کلید دسترسی در حافظه همین زبانه می‌ماند.</small></form></main>;
}
