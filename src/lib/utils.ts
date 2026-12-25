import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Classes of a link inside the content. */
export const link = "underline decoration-input underline-offset-4 hover:decoration-current";
