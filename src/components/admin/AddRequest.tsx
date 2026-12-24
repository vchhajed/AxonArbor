"use client";

import { useState } from "react";
import { addRequestByAdmin } from "@/app/admin/request-actions";
import { RequestForm } from "@/components/requests/CompanyRequests";
import { AdminButton } from "./ui";

/** "Add request": the team records a request that came offline (Richa, 18 Dec). */
export function AddRequest({ companies }: { companies: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="Add a request" className="mt-6">
      <AdminButton variant="dark" size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "Close" : "Add request"}
      </AdminButton>
      {open && (
        <div className="mt-4 border border-grey-200 bg-paper p-6">
          <p className="mb-8 text-sm text-grey-600">
            For a request that came by phone, email or a meeting. It’s added to the board with suggestions like any other. Untick the box at the top if the company shouldn’t be emailed.
          </p>
          <RequestForm admin={{ companies, save: addRequestByAdmin }} />
        </div>
      )}
    </section>
  );
}
