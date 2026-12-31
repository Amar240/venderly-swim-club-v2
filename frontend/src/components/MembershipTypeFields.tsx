import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useFieldArray, type UseFormReturn } from "react-hook-form";
import type { PricingInput } from "../lib/api";
import { BLANK_MEMBERSHIP_TYPE, MAX_MEMBERSHIP_TYPES, type PricingFormValues } from "../lib/pricingForm";
import { Button } from "./ui/button";

interface MembershipTypeFieldsProps {
  form: UseFormReturn<PricingFormValues, unknown, PricingInput>;
  renderField: (
    name: `membershipTypes.${number}.name` | `membershipTypes.${number}.bondCents`,
    label: string,
    hint?: string,
    inputMode?: "text" | "decimal"
  ) => ReactNode;
}

/** One row per membership type. The last row left cannot be removed, because a club needs at least one. */
export const MembershipTypeFields = ({ form, renderField }: MembershipTypeFieldsProps) => {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "membershipTypes" });

  const removeRow = (index: number) => {
    // Moved first, because the focus would be lost along with the button that was pressed.
    form.setFocus(`membershipTypes.${index === 0 ? 1 : index - 1}.name`);
    remove(index);
  };

  return (
    <>
      {fields.map((field, index) => (
        <fieldset key={field.id} className="mb-5 border-b border-hairline pb-3">
          <legend className="mb-3 text-support font-medium text-muted-foreground">Membership type {index + 1}</legend>
          <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
            {renderField(`membershipTypes.${index}.name`, "Name", undefined, "text")}
            {renderField(`membershipTypes.${index}.bondCents`, "Bond amount", "In dollars. Enter 0 for no bond")}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                {...form.register(`membershipTypes.${index}.trial`)}
                className="size-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
              Trial year
            </label>
            {fields.length > 1 ? (
              <Button type="button" variant="ghost" onClick={() => removeRow(index)}>
                Remove<span className="sr-only"> membership type {index + 1}</span>
              </Button>
            ) : null}
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={fields.length >= MAX_MEMBERSHIP_TYPES}
          onClick={() => append(BLANK_MEMBERSHIP_TYPE)}
        >
          <Plus aria-hidden="true" />
          Add a membership type
        </Button>
        {fields.length >= MAX_MEMBERSHIP_TYPES ? (
          <p className="text-support text-muted-foreground">You can have up to {MAX_MEMBERSHIP_TYPES} types.</p>
        ) : null}
      </div>
    </>
  );
};
