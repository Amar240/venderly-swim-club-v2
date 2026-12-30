import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { type FieldPath, useForm } from "react-hook-form";
import { toast } from "sonner";
import { useSavePricing } from "../hooks/usePricing";
import { useUnsavedChangesGuard } from "../hooks/useUnsavedChangesGuard";
import type { ClubPricing, PricingInput } from "../lib/api";
import { describePricingError } from "../lib/apiErrors";
import { formatDay } from "../lib/formatDay";
import {
  countChanges,
  createPricingFormSchema,
  type PricingFormValues,
  readExampleRules,
  toFormValues
} from "../lib/pricingForm";
import { PricingExample } from "./PricingExample";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field } from "./ui/field";

interface PricingFormProps {
  /** Null while a club sets its prices for the first time. */
  pricing: ClubPricing | null;
  onDiscard: () => void;
}

export const PricingForm = ({ pricing, onDiscard }: PricingFormProps) => {
  const schema = useMemo(() => createPricingFormSchema(new Date().getFullYear()), []);
  const saved = useMemo(() => toFormValues(pricing), [pricing]);
  const form = useForm<PricingFormValues, unknown, PricingInput>({
    resolver: zodResolver(schema),
    mode: "onBlur",
    reValidateMode: "onBlur",
    defaultValues: saved
  });
  const { errors } = form.formState;
  const typed = form.watch();
  const changeCount = countChanges(typed, saved);
  const blocker = useUnsavedChangesGuard(changeCount > 0);
  const save = useSavePricing();

  const changesLabel = `${changeCount} unsaved ${changeCount === 1 ? "change" : "changes"}`;
  const childMaxAge = Number.parseInt(typed.childMaxAge, 10);

  const renderField = (
    name: FieldPath<PricingFormValues>,
    label: string,
    hint: string,
    inputMode: "decimal" | "numeric" = "decimal"
  ) => {
    const { ref, onBlur, ...input } = form.register(name, { onChange: () => form.clearErrors(name) });
    return (
      <Field
        {...input}
        // An empty field is only a mistake once the form is saved.
        onBlur={(event) => {
          if (event.target.value) void onBlur(event);
        }}
        id={`pricing-${name}`}
        inputRef={ref}
        label={label}
        hint={hint}
        inputMode={inputMode}
        autoComplete="off"
        // Keeps the field clear of the sticky footer when it is reached with the keyboard.
        className="scroll-mb-40 scroll-mt-20 tabular-nums"
        required
        error={errors[name]?.message}
      />
    );
  };

  return (
    <form
      noValidate
      className="flex flex-1 flex-col"
      onSubmit={form.handleSubmit((values) =>
        save.mutate(values, {
          onSuccess: (result) => {
            form.reset(toFormValues(result));
            toast.success("Pricing saved.");
          }
        })
      )}
    >
      <div className="grid items-start gap-5 pb-6 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <FieldCard
            title="Membership"
            description="A family's price is worked out from the ages they enter. They never pick a plan."
          >
            {renderField("seasonYear", "Season", "The year these prices are for", "numeric")}
            {renderField("adultPriceCents", "Adult price", "In dollars, per adult, per season")}
            {renderField("childPriceCents", "Child price", "In dollars, per child, per season")}
            {renderField(
              "childMaxAge",
              "Counts as a child up to age",
              Number.isNaN(childMaxAge)
                ? "Anyone older pays the adult price"
                : `${childMaxAge + 1} and over pays the adult price`,
              "numeric"
            )}
            {renderField("maxMembers", "Most people per household", "Larger families contact the club", "numeric")}
          </FieldCard>
          <FieldCard title="Add-ons" description="Extras a family can add during registration.">
            {renderField("babysitterPriceCents", "Babysitter pass", "In dollars, per season")}
            {renderField("babysitterLimit", "Passes per household", "Enter 0 if you do not offer them", "numeric")}
          </FieldCard>
          <FieldCard title="Guest passes" description="Sold at the gate or by members ahead of a visit.">
            {renderField("guestPassAdultCents", "Adult guest", "In dollars, per visit")}
            {renderField("guestPassChildCents", "Child guest", "In dollars, per visit")}
          </FieldCard>
        </div>
        <PricingExample rules={readExampleRules(typed)} />
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-auto space-y-3 border-t bg-card px-4 py-3 shell:-mx-10 shell:px-10">
        {save.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{describePricingError(save.error)}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-support text-muted-foreground">
            {changeCount > 0 ? <Badge variant="warning">{changesLabel}</Badge> : null}
            {pricing ? describeLastSave(pricing) : "Not saved yet."}
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending || (pricing !== null && changeCount === 0)}
              onClick={() => {
                form.reset(saved);
                save.reset();
                onDiscard();
              }}
            >
              Discard
            </Button>
            <Button type="submit" disabled={save.isPending || changeCount === 0}>
              {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {save.isPending ? "Saving changes…" : "Save changes"}
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={blocker.state === "blocked"} onOpenChange={(open) => !open && blocker.reset?.()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave without saving?</DialogTitle>
            <DialogDescription>
              You have {changesLabel} to your pricing. If you leave now, they will be lost.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => blocker.reset?.()}>
              Keep editing
            </Button>
            <Button type="button" variant="destructive" onClick={() => blocker.proceed?.()}>
              Leave without saving
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
};

const describeLastSave = ({ updatedAt, updatedByName }: ClubPricing): string =>
  `Last saved ${updatedByName ? `by ${updatedByName} ` : ""}on ${formatDay(updatedAt)}.`;

const FieldCard = ({ title, description, children }: { title: string; description: string; children: ReactNode }) => (
  <Card className="p-6">
    <h2 className="font-display text-base font-semibold">{title}</h2>
    <p className="mb-5 mt-1.5 text-sm text-muted-foreground">{description}</p>
    <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">{children}</div>
  </Card>
);
