import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// Teaches the class merger our own names from tailwind.config.ts, so a page can still override them.
const twMerge = extendTailwindMerge({
  extend: {
    theme: { radius: ["card", "badge"], text: ["support"], spacing: ["row"] }
  }
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
