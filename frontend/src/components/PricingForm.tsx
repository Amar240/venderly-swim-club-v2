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
import { isPricingComplete } from "../lib/pricing";
import {
  countChanges,
  createPricingFormSchema,
  type PricingFormValues,
  readExampleRules,
  toFormValues
} from "../lib/pricingForm";
import { MembershipTypeFields } from "./MembershipTypeFields";
import { PricingExample } from "./PricingExample";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field } from "./ui/field";

/** Every field that is typed as text, including those in a membership type's row. */
type PricingTextPath = Exclude<
  FieldPath<PricingFormValues>,
  "membershipTypes" | `membershipTypes.${number}` | `membershipTypes.${number}.trial`
>;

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
  const typed = form.watch();
  const changeCount = countChanges(typed, saved);
  const blocker = useUnsavedChangesGuard(changeCount > 0);
  const save = useSavePricing();

  const changesLabel = `${changeCount} unsaved ${changeCount === 1 ? "change" : "changes"}`;

  const renderField = (
    name: PricingTextPath,
    label: string,
    hint?: string,
    inputMode: "decimal" | "numeric" | "text" = "decimal"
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
        error={form.getFieldState(name, form.formState).error?.message}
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
          {isPricingComplete(pricing) ? null : (
            <Alert role="note" className="bg-accent-row">
              <AlertDescription>
                Add at least one membership type. Registrations can&apos;t be priced until you do.
              </AlertDescription>
            </Alert>
          )}
          <FieldCard title="Season" description="Prices are set for one season at a time.">
            {renderField("seasonYear", "Season", "The year these prices are for", "numeric")}
          </FieldCard>
          <FieldCard title="Membership price" description="Adults and children cost the same after the first member.">
            {renderField("firstMemberCents", "First member", "In dollars, per season")}
            {renderField("additionalMemberCents", "Each additional member", "In dollars, per person, per season")}
          </FieldCard>
          <FieldCard title="Household" description="Who can be on one membership.">
            {renderField("maxAdults", "Most adults", "Including the person signing up", "numeric")}
            {renderField("maxChildren", "Most children", "Enter 0 if children cannot be added", "numeric")}
            {renderField("childMaxAge", "Oldest child age", "Anyone older counts as an adult", "numeric")}
          </FieldCard>
          <Card className="p-6">
            <CardHeading
              title="Membership types"
              description="Use the same names as your sign-up form. Registrations are matched to a type by name."
            />
            <MembershipTypeFields form={form} renderField={renderField} />
          </Card>
          <FieldCard title="Extras" description="Added to a membership when a family chooses them, except where noted.">
            {renderField("ownerNowCents", "Part owner now", "In dollars, for trial year types only")}
            {renderField("babysitterPriceCents", "Babysitter price", "In dollars, per babysitter, per season")}
            {renderField("babysitterLimit", "Babysitters per household", "Enter 0 if you do not offer them", "numeric")}
            {renderField(
              "adultAsChildFeeCents",
              "Fee for an adult listed as a child",
              "Shown to families. Not added to the total."
            )}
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

const CardHeading = ({ title, description }: { title: string; description: string }) => (
  <>
    <h2 className="font-display text-base font-semibold">{title}</h2>
    <p className="mb-5 mt-1.5 text-sm text-muted-foreground">{description}</p>
  </>
);

const FieldCard = ({ title, description, children }: { title: string; description: string; children: ReactNode }) => (
  <Card className="p-6">
    <CardHeading title={title} description={description} />
    <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">{children}</div>
  </Card>
);
