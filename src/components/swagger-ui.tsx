"use client";

import { useEffect, useRef, useState } from "react";
import { openApiDocument } from "@/modules/openapi/openapi";

type SwaggerUiConfig = {
  spec: unknown;
  domNode: HTMLElement;
  deepLinking: boolean;
  docExpansion: "list" | "full" | "none";
  tryItOutEnabled: boolean;
  presets: unknown[];
  layout: string;
};

type SwaggerUiBundle = ((config: SwaggerUiConfig) => unknown) & {
  presets: { apis: unknown };
};

declare global {
  interface Window {
    SwaggerUIBundle?: SwaggerUiBundle;
  }
}

export function SwaggerApiReference() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let disposed = false;
    const mountNode = mountRef.current;
    const script = document.createElement("script");
    script.src = "/vendor/swagger-ui-bundle.js";
    script.async = true;
    script.onload = () => {
      const swaggerUi = window.SwaggerUIBundle;
      const domNode = mountNode;
      if (disposed || !swaggerUi || !domNode) {
        if (!disposed) setHasError(true);
        return;
      }

      swaggerUi({
        spec: openApiDocument,
        domNode,
        deepLinking: true,
        docExpansion: "list",
        tryItOutEnabled: true,
        presets: [swaggerUi.presets.apis],
        layout: "BaseLayout",
      });
      setIsLoaded(true);
    };
    script.onerror = () => {
      if (!disposed) setHasError(true);
    };
    document.head.appendChild(script);

    return () => {
      disposed = true;
      script.remove();
      mountNode?.replaceChildren();
    };
  }, []);

  return (
    <>
      {!isLoaded && !hasError && <p className="p-6 text-sm text-slate-600">Loading API reference…</p>}
      {hasError && <p role="alert" className="p-6 text-sm text-red-700">Swagger UI could not be loaded. Refresh the page to try again.</p>}
      <div ref={mountRef} />
    </>
  );
}
