"use client";
import { AlertCircle, LoaderCircle } from "lucide-react";
export function LoadingState({ label = "در حال بارگذاری…" }: { label?: string }) { return <div className="tech-loading" role="status"><LoaderCircle className="spin" size={19} />{label}</div>; }
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) { return <div className="tech-error" role="alert"><AlertCircle size={18} />{message}{retry && <button className="tech-button secondary" onClick={retry}>تلاش دوباره</button>}</div>; }
