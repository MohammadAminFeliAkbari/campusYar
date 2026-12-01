"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { authApi, requestApi, skillsApi } from "@/lib/client/api";
import RequestForm from "@/components/request-form";
import { ErrorState, LoadingState } from "@/components/portal-ui";

export default function NewRequestPage() {
  const router = useRouter(); const queryClient = useQueryClient(); const session = useQuery({ queryKey: ["session"], queryFn: authApi.me, retry: false }); const skills = useQuery({ queryKey: ["skills"], queryFn: skillsApi.list });
  const create = useMutation({ mutationFn: requestApi.create, onSuccess: async (created) => { await queryClient.invalidateQueries({ queryKey: ["requests"] }); await queryClient.invalidateQueries({ queryKey: ["statistics"] }); router.push(`/requests/${created.id}`); } });
  if (session.isPending || skills.isPending) return <LoadingState />;
  if (!session.data?.user || !["REPORTER", "SUPERVISOR"].includes(session.data.user.role)) return <div className="state-card error-state" role="alert">این حساب مجوز ثبت درخواست ندارد.</div>;
  if (skills.isError) return <ErrorState error={skills.error} retry={() => void skills.refetch()} />;
  return <div className="page-stack"><div className="page-heading"><div><Link href="/requests" className="back-link"><ArrowRight size={16} />بازگشت به درخواست‌ها</Link><span className="eyebrow">درخواست تازه</span><h1>ثبت درخواست نگهداشت</h1><p>مشخصات محل، شدت اولویت و مهارت‌های موردنیاز را ثبت کنید.</p></div></div><section className="panel form-panel"><div className="panel-title"><div><h2>اطلاعات درخواست</h2><p>مالک درخواست از نشست کاربری شناسایی می‌شود.</p></div></div>{create.error && <div className="notice error" role="alert">{create.error.message}</div>}<RequestForm skills={skills.data} busy={create.isPending} onSubmit={(value) => create.mutate({ ...value, room: value.room || undefined })} /></section></div>;
}
