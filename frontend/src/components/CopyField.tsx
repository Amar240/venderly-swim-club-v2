import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

interface CopyFieldProps {
  id: string;
  label: string;
  value: string;
  hint: string;
  /** What the button copies, such as "link". Also used in the messages. */
  copies: string;
}

/** A value to read and copy, never to edit. */
export const CopyField = ({ id, label, value, hint, copies }: CopyFieldProps) => {
  const copyValue = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`The ${copies} was copied.`);
    } catch {
      toast.error(`We couldn't copy the ${copies}. Select it and copy it yourself.`);
    }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={id}
          readOnly
          value={value}
          aria-describedby={`${id}-hint`}
          onFocus={(event) => event.target.select()}
        />
        <Button type="button" variant="outline" onClick={() => void copyValue()}>
          <Copy aria-hidden="true" /> Copy {copies}
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
    </div>
  );
};
