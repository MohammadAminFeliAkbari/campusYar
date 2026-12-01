"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import type { Skill } from "@/lib/client/api";

export const requestFormSchema = z.object({ title: z.string().trim().min(3, "عنوان حداقل ۳ نویسه دارد.").max(160), description: z.string().trim().min(10, "شرح حداقل ۱۰ نویسه دارد.").max(5000), building: z.string().trim().min(1, "نام ساختمان الزامی است.").max(120), room: z.string().max(80), priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]), latitude: z.string().min(1, "عرض جغرافیایی الزامی است.").transform(Number).pipe(z.number().min(-90).max(90)), longitude: z.string().min(1, "طول جغرافیایی الزامی است.").transform(Number).pipe(z.number().min(-180).max(180)), requiredSkillIds: z.array(z.string()) });
export type RequestFormValues = z.input<typeof requestFormSchema>;
type RequestFormOutput = z.output<typeof requestFormSchema>;
export default function RequestForm({ skills, initial, busy, onSubmit, submitLabel = "ثبت درخواست" }: { skills: Skill[]; initial?: Partial<RequestFormValues>; busy?: boolean; onSubmit: (data: RequestFormOutput) => void; submitLabel?: string }) {
  const { register, handleSubmit, formState: { errors } } = useForm<RequestFormValues, unknown, RequestFormOutput>({ resolver: zodResolver(requestFormSchema), defaultValues: { title: "", description: "", building: "", room: "", priority: "MEDIUM", latitude: "", longitude: "", requiredSkillIds: [], ...initial } });
  return <form className="request-editor" onSubmit={handleSubmit(onSubmit)} noValidate>
    <label className="wide-field">عنوان درخواست<input {...register("title")} aria-invalid={!!errors.title} placeholder="برای نمونه: نشتی آب در آزمایشگاه" />{errors.title && <small className="field-error">{errors.title.message}</small>}</label>
    <label className="wide-field">شرح مشکل<textarea rows={4} {...register("description")} aria-invalid={!!errors.description} placeholder="شرح دقیق مشکل و اقدام موردنیاز" />{errors.description && <small className="field-error">{errors.description.message}</small>}</label>
    <label>ساختمان<input {...register("building")} aria-invalid={!!errors.building} />{errors.building && <small className="field-error">{errors.building.message}</small>}</label>
    <label>اتاق<input {...register("room")} /></label>
    <label>اولویت<select {...register("priority")}><option value="LOW">کم</option><option value="MEDIUM">معمولی</option><option value="HIGH">زیاد</option><option value="URGENT">فوری</option></select></label>
    <label>عرض جغرافیایی<input type="number" step="any" {...register("latitude")} aria-invalid={!!errors.latitude} placeholder="35.70000" dir="ltr" />{errors.latitude && <small className="field-error">{errors.latitude.message}</small>}</label>
    <label>طول جغرافیایی<input type="number" step="any" {...register("longitude")} aria-invalid={!!errors.longitude} placeholder="51.40000" dir="ltr" />{errors.longitude && <small className="field-error">{errors.longitude.message}</small>}</label>
    <fieldset className="wide-field skills-field"><legend>مهارت‌های موردنیاز</legend><div className="checkbox-grid">{skills.map((skill) => <label key={skill.id}><input type="checkbox" value={skill.id} {...register("requiredSkillIds")} />{skill.name}</label>)}</div></fieldset>
    <div className="form-footer wide-field"><p>درخواست به حساب کاربری فعلی متصل می‌شود.</p><button className="button primary" disabled={busy}>{busy ? "در حال ذخیره…" : submitLabel}</button></div>
  </form>;
}
