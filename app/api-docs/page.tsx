import Link from "next/link";
import { SwaggerApiReference } from "@/components/swagger-ui";
import "swagger-ui-react/swagger-ui.css";

export const metadata = {
  title: "API Docs | CampusYar",
  description: "Interactive OpenAPI reference for the CampusYar backend.",
};

export default function ApiDocsPage() {
  return (
    <main className="min-h-screen bg-white">
      <header className="border-b border-slate-200 px-6 py-5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <h1 className="text-xl font-semibold text-slate-950">CampusYar API</h1>
          <Link className="text-sm font-medium text-blue-700 hover:text-blue-900" href="/">
            Back to CampusYar
          </Link>
          <a className="text-sm font-medium text-blue-700 hover:text-blue-900" href="/api/openapi.json">
            OpenAPI JSON
          </a>
        </div>
      </header>
      <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <SwaggerApiReference />
      </section>
    </main>
  );
}
