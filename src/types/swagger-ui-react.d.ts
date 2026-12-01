declare module "swagger-ui-react" {
  import type { ComponentType } from "react";

  const SwaggerUI: ComponentType<{
    spec: unknown;
    docExpansion?: "list" | "full" | "none";
    deepLinking?: boolean;
    tryItOutEnabled?: boolean;
  }>;

  export default SwaggerUI;
}
