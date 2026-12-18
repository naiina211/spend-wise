import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Spinner } from "@/components/ui/Spinner";
import { useAuth } from "@/context/AuthContext";

export function FullPageLoader() {
  return (
    <div className="grid min-h-screen place-items-center text-ink-faint" role="status" aria-label="Loading">
      <Spinner className="size-6" />
    </div>
  );
}

/** Pages that need a signed-in user. Remembers where the visitor was going. */
export function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullPageLoader />;
  if (status === "unauthenticated") return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** Login and register. Signed-in users are sent on to where they were headed. */
export function PublicOnlyRoute() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullPageLoader />;
  if (status === "authenticated") return <Navigate to={location.state?.from || "/"} replace />;
  return <Outlet />;
}
