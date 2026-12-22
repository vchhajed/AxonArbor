import type { RequestStatus } from "./data";

/** Requests that are finished: done (deal closed), closed or cancelled. */
export const FINISHED_STATUSES: readonly RequestStatus[] = ["done", "closed", "cancelled"];
