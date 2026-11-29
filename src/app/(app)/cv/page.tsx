import { redirect } from "next/navigation";
import { legacyCvRedirect } from "@/lib/documents-catalog";

/** CVs now live in Documents (old bookmarks and links keep working). */
export default function LegacyCvPage() {
  redirect(legacyCvRedirect([]));
}
