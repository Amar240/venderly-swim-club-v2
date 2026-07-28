import { zodResolver } from "@hookform/resolvers/zod";
import axios from "axios";
import { AnimatePresence, m } from "framer-motion";
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { z } from "zod";
import { SplashBrand } from "../components/SplashBrand";
import { api } from "../lib/api";
import { setDemoCapability } from "../lib/demoSession";
import { BOOKING_URL } from "../lib/marketingLinks";

const demoFormSchema = z.object({
  clubName: z.string().trim().min(1, "Enter your club name").max(160, "Club name is too long"),
  contactName: z.string().trim().min(1, "Enter your name").max(120, "Name is too long"),
  email: z.string().trim().email("Enter a valid email address")
});

type DemoFormValues = z.infer<typeof demoFormSchema>;

type StartResponse = {
  demoClubId: string;
  prospectId: string;
  expiresAt: string;
};

type SampleResponse = {
  jobId: string;
  membershipsCreated: number;
  personsCreated: number;
  warnings: string[];
  isSample: true;
};

type ErrorEnvelope = {
  error?: {
    code?: string;
    message?: string;
  };
  warnings?: string[];
};

type DemoView =
  | { status: "start" }
  | { status: "loading" }
  | { status: "success"; clubId: string; result: SampleResponse }
  | { status: "error"; title: string; message: string; warnings: string[] };

export const Demo = () => {
  const [view, setView] = useState<DemoView>({ status: "start" });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors }
  } = useForm<DemoFormValues>({
    resolver: zodResolver(demoFormSchema),
    defaultValues: {
      clubName: "",
      contactName: "",
      email: ""
    }
  });

  const showRequestError = (error: unknown): void => {
    if (axios.isAxiosError<ErrorEnvelope>(error)) {
      const status = error.response?.status;
      const serverMessage = error.response?.data?.error?.message;
      if (status === 429) {
        setView({
          status: "error",
          title: "Too many demo requests.",
          message: "Please wait a few minutes, then try again.",
          warnings: []
        });
        return;
      }
      if (status === 404 || status === 500) {
        setView({
          status: "error",
          title: "The demo service is temporarily unavailable.",
          message: serverMessage ?? "Please wait a moment and try again.",
          warnings: error.response?.data?.warnings ?? []
        });
        return;
      }
      if (status === 400 || status === 422) {
        setView({
          status: "error",
          title: "We could not build the sample club.",
          message: serverMessage ?? "Please check your details and try again.",
          warnings: error.response?.data?.warnings ?? []
        });
        return;
      }
    }

    setView({
      status: "error",
      title: "Something went wrong.",
      message: "Please check your connection and try again.",
      warnings: []
    });
  };

  const submit = async (values: DemoFormValues): Promise<void> => {
    setView({ status: "loading" });

    try {
      const start = await api.post<StartResponse>("/demo/start", values);
      setDemoCapability({
        demoClubId: start.data.demoClubId,
        prospectId: start.data.prospectId
      });
      const sample = await api.post<SampleResponse>(`/demo/${start.data.demoClubId}/sample`);
      setView({
        status: "success",
        clubId: start.data.demoClubId,
        result: sample.data
      });
    } catch (error) {
      showRequestError(error);
    }
  };

  const startAnotherDemo = (): void => {
    reset();
    setView({ status: "start" });
  };

  return (
    <div className="vld vld-demo-page">
      <div className="vld-grid-bg" aria-hidden="true" />
      <main className="vld-demo-main">
        <SplashBrand />
        <AnimatePresence mode="wait" initial={false}>
          {view.status === "start" ? (
            <m.section
              className="vld-demo-card vld-start-card"
              key="start"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.25 }}
            >
              <span className="vld-eyebrow">Live demo</span>
              <h1>See your club come alive.</h1>
              <p>Tell us about your club and we will open a working Splash Manager dashboard for you.</p>

              <form className="vld-demo-form" onSubmit={handleSubmit(submit)} noValidate>
                <div className="vld-form-grid">
                  <label className="vld-field vld-field-wide">
                    <span>Club name</span>
                    <input type="text" autoComplete="organization" {...register("clubName")} />
                    {errors.clubName ? <small role="alert">{errors.clubName.message}</small> : null}
                  </label>
                  <label className="vld-field">
                    <span>Your name</span>
                    <input type="text" autoComplete="name" {...register("contactName")} />
                    {errors.contactName ? <small role="alert">{errors.contactName.message}</small> : null}
                  </label>
                  <label className="vld-field">
                    <span>Email</span>
                    <input type="email" autoComplete="email" {...register("email")} />
                    {errors.email ? <small role="alert">{errors.email.message}</small> : null}
                  </label>
                </div>

                <button className="vld-button vld-button-primary vld-submit-button" type="submit">
                  See my club <span aria-hidden="true">→</span>
                </button>
              </form>

              <a className="vld-guided-link" href={BOOKING_URL} target="_blank" rel="noopener noreferrer">
                Prefer a guided tour? <span>Schedule your demo</span>
              </a>
              <Link className="vld-back-link" to="/">
                <ArrowLeft aria-hidden="true" /> Back to home
              </Link>
            </m.section>
          ) : null}

          {view.status === "loading" ? (
            <m.section
              className="vld-demo-card vld-state-card"
              key="loading"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.25 }}
              aria-live="polite"
            >
              <div className="vld-state-icon vld-state-icon-loading">
                <Loader2 aria-hidden="true" />
              </div>
              <h1>Building your sample club...</h1>
              <p>We are loading memberships, live pool activity, guest passes, and reports.</p>
            </m.section>
          ) : null}

          {view.status === "success" ? (
            <m.section
              className="vld-demo-card vld-state-card"
              key="success"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.25 }}
              aria-live="polite"
            >
              <div className="vld-state-icon vld-state-icon-success">
                <CheckCircle2 aria-hidden="true" />
              </div>
              <h1>Your club is ready.</h1>
              <p>
                This is a sample club, named for you. When you start your trial we bring your real member list
                across automatically.
              </p>
              <div className="vld-result-stats">
                <div>
                  <b>{view.result.membershipsCreated}</b>
                  <span>memberships</span>
                </div>
                <div>
                  <b>{view.result.personsCreated}</b>
                  <span>total members</span>
                </div>
              </div>
              {view.result.warnings.length > 0 ? (
                <details className="vld-warning-list">
                  <summary>{view.result.warnings.length} rows needed attention</summary>
                  <ul>
                    {view.result.warnings.map((warning, index) => (
                      <li key={`${index}-${warning}`}>{warning}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <Link
                className="vld-button vld-button-primary vld-dashboard-button"
                to={`/demo/${view.clubId}/dashboard`}
              >
                Explore your dashboard <span aria-hidden="true">→</span>
              </Link>
              <button className="vld-back-link vld-state-back" type="button" onClick={startAnotherDemo}>
                <ArrowLeft aria-hidden="true" /> Start another demo
              </button>
            </m.section>
          ) : null}

          {view.status === "error" ? (
            <m.section
              className="vld-demo-card vld-state-card"
              key="error"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.25 }}
              aria-live="assertive"
            >
              <div className="vld-state-icon vld-state-icon-error">
                <AlertCircle aria-hidden="true" />
              </div>
              <h1>{view.title}</h1>
              <p>{view.message}</p>
              {view.warnings.length > 0 ? (
                <details className="vld-warning-list" open>
                  <summary>{view.warnings.length} rows needed attention</summary>
                  <ul>
                    {view.warnings.map((warning, index) => (
                      <li key={`${index}-${warning}`}>{warning}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <button className="vld-button vld-button-primary vld-error-button" type="button" onClick={startAnotherDemo}>
                Try again
              </button>
              <a className="vld-guided-link" href={BOOKING_URL} target="_blank" rel="noopener noreferrer">
                Need help? <span>Schedule your demo</span>
              </a>
              <Link className="vld-back-link vld-state-back" to="/">
                <ArrowLeft aria-hidden="true" /> Back to home
              </Link>
            </m.section>
          ) : null}
        </AnimatePresence>
      </main>
    </div>
  );
};
