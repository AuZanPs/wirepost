import { createBrowserRouter, Navigate, type RouteObject } from "react-router";
import { RootLayout, RouteError, PageFallback } from "./pages/Root";

type PageModule = { default: React.ComponentType };
const page = (load: () => Promise<PageModule>): Pick<RouteObject, "lazy"> => ({
  lazy: async () => ({ Component: (await load()).default }),
});

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <PageFallback />,
    children: [
      {
        ...page(() => import("./pages/marketing/MarketingLayout")),
        children: [
          { index: true, ...page(() => import("./pages/marketing/Landing")) },
          { path: "pricing", ...page(() => import("./pages/marketing/PricingPage")) },
          { path: "docs", ...page(() => import("./pages/marketing/Docs")) },
          { path: "terms", ...page(() => import("./pages/legal/Terms")) },
          { path: "privacy", ...page(() => import("./pages/legal/Privacy")) },
          { path: "dpa", ...page(() => import("./pages/legal/Dpa")) },
          { path: "security", ...page(() => import("./pages/legal/Security")) },
        ],
      },
      { path: "login", ...page(() => import("./pages/auth/Login")) },
      { path: "signup", ...page(() => import("./pages/auth/Signup")) },
      {
        path: "app",
        ...page(() => import("./pages/app/AppLayout")),
        children: [
          { index: true, ...page(() => import("./pages/app/Overview")) },
          { path: "apps", ...page(() => import("./pages/app/Apps")) },
          {
            path: "apps/:appId",
            ...page(() => import("./pages/app/AppDetail")),
            children: [
              { index: true, element: <Navigate to="endpoints" replace /> },
              { path: "endpoints", ...page(() => import("./pages/app/AppEndpoints")) },
              { path: "messages", ...page(() => import("./pages/app/AppMessages")) },
              { path: "deliveries", ...page(() => import("./pages/app/AppDeliveries")) },
              { path: "portal", ...page(() => import("./pages/app/AppPortal")) },
            ],
          },
          { path: "event-types", ...page(() => import("./pages/app/EventTypes")) },
          { path: "settings", ...page(() => import("./pages/app/Settings")) },
        ],
      },
      { path: "portal", ...page(() => import("./pages/portal/Portal")) },
      { path: "*", ...page(() => import("./pages/NotFound")) },
    ],
  },
];

export const router = createBrowserRouter(routes);
