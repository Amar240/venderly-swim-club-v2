import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { AdminSignIn } from "../components/AdminSignIn";
import { PinSignIn } from "../components/PinSignIn";
import { Card, CardContent } from "../components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { useAuth } from "../hooks/useAuth";
import { getHomePath } from "../lib/workspaces";

export const Login = () => {
  const { isAuthenticated, staff } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (isAuthenticated) {
      navigate(getHomePath(staff), { replace: true });
    }
  }, [isAuthenticated, navigate, staff]);

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-brand-background px-4 pb-6 pt-20 sm:px-6">
      <Link
        to="/"
        className="absolute left-4 top-4 inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm font-semibold text-brand-primary hover:text-brand-primaryHover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Splash Manager
      </Link>
      <Card className="w-full max-w-md shadow-none">
        <CardContent className="p-5 sm:p-8">
          <Tabs defaultValue="admin">
            <TabsList className="grid h-auto w-full grid-cols-2" aria-label="How to sign in">
              <TabsTrigger value="admin">Admin sign-in</TabsTrigger>
              <TabsTrigger value="pin">Staff PIN</TabsTrigger>
            </TabsList>
            {/* Stays mounted so a look at the other tab does not lose a half-finished sign-in. */}
            <TabsContent value="admin" forceMount className="mt-8 data-[state=inactive]:hidden">
              <AdminSignIn />
            </TabsContent>
            <TabsContent value="pin" className="mt-8">
              <PinSignIn />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </main>
  );
};
