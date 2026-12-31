import { Download } from "lucide-react";
import { downloadJson } from "../lib/downloadJson";
import { Button } from "./ui/button";
import { DialogFooter } from "./ui/dialog";

interface JsonDetailsProps {
  value: unknown;
  /** Names the box for screen readers. */
  label: string;
  fileName: string;
}

/** Shows JSON inside a dialog, with a button that downloads it. */
export const JsonDetails = ({ value, label, fileName }: JsonDetailsProps) => (
  <>
    <pre
      tabIndex={0}
      role="region"
      aria-label={label}
      className="max-h-[50vh] overflow-auto rounded-lg border border-border bg-background p-4 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      {JSON.stringify(value, null, 2)}
    </pre>
    <DialogFooter>
      <Button onClick={() => downloadJson(value, fileName)}>
        <Download aria-hidden="true" />
        Download
      </Button>
    </DialogFooter>
  </>
);
