import { redirect } from "next/navigation";

// Call-backs now sit on the Enquiries page, under Due today.
export default function Page() {
  redirect("/crm?tab=due");
}
