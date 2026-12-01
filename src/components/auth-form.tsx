"use client";

import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { authApi, type User } from "@/lib/client/api";

const schema = z.object({ email: z.email("ایمیل معتبر وارد کنید.").max(254), password: z.string().min(1, "گذرواژه را وارد کنید.").max(128), name: z.string().trim().min(2, "نام حداقل دو نویسه دارد.").max(120).optional() }).superRefine((value, context) => {
  if (typeof window !== "undefined" && window.location.pathname === "/register" && value.password.length < 12) context.addIssue({ code: "custom", path: ["password"], message: "گذرواژه باید حداقل ۱۲ نویسه باشد." });
});
type FormValues = z.infer<typeof schema>;

export default function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter(); const queryClient = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "", name: "" } });
  const mutation = useMutation({ mutationFn: (input: FormValues) => mode === "login" ? authApi.login({ email: input.email, password: input.password }) : authApi.register({ email: input.email, name: input.name ?? "", password: input.password }), onSuccess: ({ user }: { user: User }) => { queryClient.setQueryData(["session"], { user }); router.replace("/dashboard"); } });
  return <main className="auth-screen" dir="rtl"><section className="auth-card"><Link href="/dashboard" className="brand-mark">ی</Link><p className="eyebrow">سامانه نگهداشت دانشگاه</p><h1>{mode === "login" ? "ورود به پردیس‌یار" : "ثبت‌نام گزارشگر"}</h1><p className="muted">{mode === "login" ? "برای ادامه، اطلاعات حساب خود را وارد کنید." : "حساب عمومی فقط با نقش گزارشگر ساخته می‌شود."}</p>
    <form onSubmit={handleSubmit((values) => mutation.mutate(values))} className="form-stack" noValidate>
      {mode === "register" && <label>نام و نام خانوادگی<input autoComplete="name" {...register("name")} aria-invalid={!!errors.name} />{errors.name && <span className="field-error">{errors.name.message}</span>}</label>}
      <label>ایمیل دانشگاه<input type="email" autoComplete="username" dir="ltr" {...register("email")} aria-invalid={!!errors.email} />{errors.email && <span className="field-error">{errors.email.message}</span>}</label>
      <label>گذرواژه<input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} dir="ltr" {...register("password")} aria-invalid={!!errors.password} />{errors.password && <span className="field-error">{errors.password.message}</span>}</label>
      {mutation.error && <div className="notice error" role="alert">{mutation.error.message}</div>}
      <button className="primary wide" disabled={mutation.isPending}>{mutation.isPending ? "در حال ارتباط با سرور…" : mode === "login" ? "ورود" : "ایجاد حساب گزارشگر"}</button>
    </form>
    <p className="auth-switch">{mode === "login" ? <>حساب ندارید؟ <Link href="/register">ثبت‌نام گزارشگر</Link></> : <>حساب دارید؟ <Link href="/login">ورود</Link></>}</p>
  </section></main>;
}
