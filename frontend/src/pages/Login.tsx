import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { ArrowLeft } from "lucide-react";
import { useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AdminSignIn } from "../components/AdminSignIn";
import { PinSignIn } from "../components/PinSignIn";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import { Skeleton } from "../components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { useAuth } from "../hooks/useAuth";
import { getSignInClub } from "../lib/api";
import { getHomePath } from "../lib/workspaces";

const isMissingClub = (error: unknown): boolean =>
  axios.isAxiosError(error) && [400, 404].includes(error.response?.status ?? 0);

const StaffPinPanel = ({ clubSlug }: { clubSlug: string }) => {
  const clubQuery = useQuery({
    queryKey: ["sign-in-club", clubSlug],
    queryFn: () => getSignInClub(clubSlug),
    retry: (failureCount, error) => !isMissingClub(error) && failureCount < 1,
    staleTime: Infinity
  });

  if (clubQuery.isPending) {
    return (
      <div role="status" aria-label="Loading the PIN keypad" className="flex flex-col items-center gap-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-12 w-72 max-w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (clubQuery.isError) {
    const isMissing = isMissingClub(clubQuery.error);
    return (
      <div role="alert" className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          {isMissing ? "This sign-in link doesn't work" : "We couldn't open the PIN keypad"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isMissing
            ? "Check the link for typing mistakes, or ask your club admin for a new one."
            : "Check your connection, then try again."}
        </p>
        {isMissing ? null : (
          <Button type="button" className="w-full" disabled={clubQuery.isFetching} onClick={() => void clubQuery.refetch()}>
            {clubQuery.isFetching ? "Trying again…" : "Try again"}
          </Button>
        )}
      </div>
    );
  }

  return <PinSignIn club={clubQuery.data} />;
};

export const Login = () => {
  const { isAuthenticated, staff } = useAuth();
  const navigate = useNavigate();
  const { clubSlug } = useParams();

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
          {clubSlug ? (
            <Tabs key={clubSlug} defaultValue="pin">
              <TabsList className="grid h-auto w-full grid-cols-2" aria-label="How to sign in">
                <TabsTrigger value="pin">Staff PIN</TabsTrigger>
                <TabsTrigger value="admin">Admin sign-in</TabsTrigger>
              </TabsList>
              <TabsContent value="pin" className="mt-8">
                <StaffPinPanel clubSlug={clubSlug} />
              </TabsContent>
              {/* Stays mounted so a look at the other tab does not lose a half-finished sign-in. */}
              <TabsContent value="admin" forceMount className="mt-8 data-[state=inactive]:hidden">
                <AdminSignIn />
              </TabsContent>
            </Tabs>
          ) : (
            <>
              <AdminSignIn />
              <p className="mt-6 border-t pt-6 text-sm text-muted-foreground">
                Working poolside? Use your club&apos;s sign-in link to enter your PIN.
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </main>
  );
};
