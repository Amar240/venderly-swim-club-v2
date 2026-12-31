import { QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "framer-motion";
import { lazy, Suspense, type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { createBrowserRouter, Navigate, Outlet, Route, RouterProvider, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { AppShell } from "./components/AppShell";
import { DemoAdminTourProvider } from "./components/DemoAdminTour";
import { PlatformShell } from "./components/PlatformShell";
import { Button } from "./components/ui/button";
import { Card, CardContent } from "./components/ui/card";
import { Skeleton } from "./components/ui/skeleton";
import { AuthProvider, useAuth } from "./hooks/useAuth";
import { UiPrefsProvider } from "./hooks/useUiPrefs";
import { queryClient } from "./lib/queryClient";
import { getDemoCapability } from "./lib/demoSession";
import { getSignInPath } from "./lib/signInPath";
import { getHomePath, getRoleRedirect, PRICING_SETTINGS } from "./lib/workspaces";
import { AdminActivity } from "./pages/AdminActivity";
import { AdminStaff } from "./pages/AdminStaff";
import { AdminWebhooks } from "./pages/AdminWebhooks";
import { Dashboard } from "./pages/Dashboard";
import { Demo } from "./pages/Demo";
import { DemoDashboard } from "./pages/DemoDashboard";
import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { Members } from "./pages/Members";
import { PlatformClubs } from "./pages/PlatformClubs";
import { PlatformTeam } from "./pages/PlatformTeam";
import { PricingSettings } from "./pages/PricingSettings";

const Reports = lazy(() => import("./pages/Reports").then((module) => ({ default: module.Reports })));

// Sonner's own text colors are too pale to meet WCAG AA, so use the design system's.
const TOAST_COLORS = {
  "--success-text": "hsl(var(--success-fg))",
  "--warning-text": "hsl(var(--warning-fg))",
  "--error-text": "hsl(var(--danger-fg))"
} as CSSProperties;

type ProtectedRouteProps = { children: ReactNode; adminOnly?: boolean; platformOnly?: boolean };

const ProtectedRoute = ({ children, adminOnly = false, platformOnly = false }: ProtectedRouteProps) => {
  const { club, isAuthenticated, restoreDemoSession, staff } = useAuth();
  const capabilityRef = useRef(getDemoCapability());
  const [attemptedRestore, setAttemptedRestore] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);

  useEffect(() => {
    if (isAuthenticated || attemptedRestore || !capabilityRef.current) return;
    setAttemptedRestore(true);
    void restoreDemoSession().then((restored) => setRestoreFailed(!restored));
  }, [attemptedRestore, isAuthenticated, restoreDemoSession]);

  if (!isAuthenticated) {
    if (capabilityRef.current && !restoreFailed) {
      return <div className="min-h-screen animate-pulse bg-brand-background" aria-label="Restoring demo session" />;
    }
    if (restoreFailed) {
      const clubId = capabilityRef.current?.demoClubId;
      return <Navigate to={clubId ? `/demo/${clubId}/dashboard` : "/demo"} replace />;
    }
    return <Navigate to={getSignInPath()} replace />;
  }

  const redirect = getRoleRedirect(staff, club, { adminOnly, platformOnly });
  return redirect ? <Navigate to={redirect} replace /> : <>{children}</>;
};

const RootRedirect = () => {
  const { isAuthenticated, staff } = useAuth();
  return <Navigate to={isAuthenticated ? getHomePath(staff) : getSignInPath()} replace />;
};

const ClubLayout = () => (
  <DemoAdminTourProvider>
    <AppShell>
      <Outlet />
    </AppShell>
  </DemoAdminTourProvider>
);

const PlatformLayout = () => (
  <PlatformShell>
    <Outlet />
  </PlatformShell>
);

const AdminRootRedirect = () => {
  const { staff } = useAuth();
  return <Navigate to={staff?.demoAdmin ? "/admin/activity" : "/admin/staff"} replace />;
};

const DemoRestrictedRoute = ({ children, fallback }: { children: ReactNode; fallback: string }) => {
  const { staff } = useAuth();
  return staff?.demoAdmin ? <Navigate to={fallback} replace /> : <>{children}</>;
};

const ReportsFallback = () => (
  <main className="mx-auto max-w-6xl p-4 md:p-6">
    <Card className="border-brand-border bg-white shadow-sm">
      <CardContent className="space-y-6 p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <Skeleton className="h-9 w-40" />
            <Skeleton className="h-4 w-64" />
          </div>
          <Skeleton className="h-11 w-48" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
        <Skeleton className="h-80 w-full" />
      </CardContent>
    </Card>
  </main>
);

const AppRoutes = () => (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/demo" element={<Demo />} />
      <Route path="/demo/:clubId/dashboard" element={<DemoDashboard />} />
      <Route path="/login" element={<Login />} />
      <Route path="/login/:clubSlug" element={<Login />} />
      <Route
        element={
          <ProtectedRoute>
            <ClubLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/members" element={<Members />} />
        <Route path="/members/:id" element={<Members />} />
        <Route
          path="/reports"
          element={
            <ProtectedRoute adminOnly>
              <Suspense fallback={<ReportsFallback />}>
                <Reports />
              </Suspense>
            </ProtectedRoute>
          }
        />
        <Route path="/admin" element={<AdminRootRedirect />} />
        <Route
          path="/admin/staff"
          element={
            <ProtectedRoute adminOnly>
              <DemoRestrictedRoute fallback="/admin/activity"><AdminStaff /></DemoRestrictedRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/activity"
          element={
            <ProtectedRoute adminOnly>
              <AdminActivity />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/webhooks"
          element={
            <ProtectedRoute adminOnly>
              <DemoRestrictedRoute fallback="/admin/activity"><AdminWebhooks /></DemoRestrictedRoute>
            </ProtectedRoute>
          }
        />
        <Route path="/settings" element={<Navigate to={PRICING_SETTINGS} replace />} />
        <Route
          path={PRICING_SETTINGS}
          element={
            <ProtectedRoute adminOnly>
              <DemoRestrictedRoute fallback="/admin/activity"><PricingSettings /></DemoRestrictedRoute>
            </ProtectedRoute>
          }
        />
      </Route>
      <Route
        element={
          <ProtectedRoute platformOnly>
            <PlatformLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/platform/clubs" element={<PlatformClubs />} />
        <Route path="/platform/team" element={<PlatformTeam />} />
      </Route>
      <Route path="*" element={<RootRedirect />} />
    </Routes>
);

/** Shown when a page crashes. Without it the router prints the error's code details to the visitor. */
const PageCrashed = () => (
  <main role="alert" className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-4 text-center">
    <h1 className="font-display text-2xl font-semibold tracking-title">This page stopped working</h1>
    <p className="text-sm text-muted-foreground">Reload the page to try again.</p>
    <Button onClick={() => window.location.reload()}>Reload page</Button>
  </main>
);

// One catch-all route holds the app's own routes. Only this kind of router can ask before leaving a page.
const router = createBrowserRouter([{ path: "*", element: <AppRoutes />, errorElement: <PageCrashed /> }]);

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <UiPrefsProvider>
          <LazyMotion features={domAnimation} strict>
            <RouterProvider router={router} />
            <Toaster richColors position="top-center" style={TOAST_COLORS} />
          </LazyMotion>
        </UiPrefsProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
