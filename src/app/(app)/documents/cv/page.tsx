import { redirect } from "next/navigation";
import { CV_SECTION_HREF } from "@/lib/documents-catalog";

/** « Documents › CV » is a filter of the Documents page. */
export default function DocumentsCvPage() {
  redirect(CV_SECTION_HREF);
}
