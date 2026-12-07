"use server";

import { AppError, USER } from "@/server/context";
import { runAction } from "@/server/action-utils";
import { serverT } from "@/server/i18n";
import { storageConfig } from "@/server/storage";
import * as docs from "@/server/services/documents";
import * as procInbox from "@/server/services/procedure-inbox";
import type { BudgetPlan, ListingInput, ListingPatch, ListingStatus, MoveInput, PlaceInput } from "@/lib/relocation";
import * as shares from "@/server/services/shares";
import type { ShareInput } from "@/server/services/shares";
import * as mv from "@/server/services/moves";
import * as proc from "@/server/services/procedures";
import * as booking from "@/server/services/listing-booking";
import type { BookingInput, BookingStepInput, BookingStepPatch } from "@/lib/booking";
import * as trips from "@/server/services/trips";
import * as timetables from "@/server/services/timetables";
import type { TravelCardInput, TripInput, TripOptionInput, TripOptionPatch, TripPatch } from "@/lib/trips";
import type { TripTimetableInput } from "@/lib/timetables";

export async function createMoveAction(input: MoveInput) {
  return runAction(async () => ({ id: (await mv.createMove(input, USER)).id }));
}

export async function createMoveFromOpportunityAction(opportunityId: string) {
  return runAction(async () => ({ id: (await mv.createMoveFromOpportunity(opportunityId, USER)).id }));
}

export async function updateMoveAction(id: string, patch: Partial<MoveInput>) {
  return runAction(async () => ({ id: (await mv.updateMove(id, patch, USER)).id }));
}

export async function updateBudgetAction(id: string, plan: Partial<BudgetPlan>) {
  return runAction(async () => ({ id: (await mv.updateBudget(id, plan, USER)).id }));
}

export async function archiveMoveAction(id: string, archived: boolean) {
  return runAction(async () => {
    await mv.archiveMove(id, archived, USER);
    return null;
  });
}

export async function deleteMoveAction(id: string) {
  return runAction(async () => {
    await mv.deleteMove(id, USER);
    return null;
  });
}

export async function createListingAction(input: ListingInput) {
  return runAction(async () => {
    const r = await mv.upsertListing(input, USER);
    return { id: r.listing.id, created: r.created };
  });
}

export async function updateListingAction(id: string, patch: ListingPatch) {
  return runAction(async () => ({ id: (await mv.updateListing(id, patch, USER)).id }));
}

export async function setListingStatusAction(id: string, status: ListingStatus, reason?: string | null) {
  return runAction(async () => ({ id: (await mv.setListingStatus(id, status, USER, reason)).id }));
}

export async function addListingNoteAction(id: string, text: string) {
  return runAction(async () => ({ id: (await mv.addListingNote(id, text, USER)).id }));
}

export async function deleteListingAction(id: string) {
  return runAction(async () => {
    await mv.deleteListing(id, USER);
    return null;
  });
}

export async function draftListingMessageAction(id: string, language: "fr" | "en") {
  return runAction(() => mv.draftListingMessage(id, language), { revalidate: false });
}

// Administrative procedures (P3)

// Booking a home, step by step (« Réservation » in the listing sheet).

export async function addBookingStepAction(listingId: string, input: BookingStepInput, afterStepId?: string | null) {
  return runAction(async () => ({ id: (await booking.addBookingStep(listingId, input, USER, { afterStepId })).step.id }));
}

export async function updateBookingStepAction(listingId: string, stepId: string, patch: BookingStepPatch) {
  return runAction(async () => {
    const r = await booking.updateBookingStep(listingId, stepId, patch, USER);
    const next = r.progress?.current ?? null;
    return { status: r.step.status, next: next ? next.title : null, listingStatus: r.listing.status };
  });
}

export async function removeBookingStepAction(listingId: string, stepId: string) {
  return runAction(async () => {
    await booking.removeBookingStep(listingId, stepId, USER);
    return null;
  });
}

export async function moveBookingStepAction(listingId: string, stepId: string, direction: -1 | 1) {
  return runAction(async () => {
    await booking.moveBookingStep(listingId, stepId, direction === -1 ? -1 : 1, USER);
    return null;
  });
}

export async function updateBookingInfoAction(listingId: string, patch: Partial<Pick<BookingInput, "channel" | "url" | "summary" | "cancellation" | "freeCancellationUntil">>) {
  return runAction(async () => {
    await booking.updateBookingInfo(listingId, patch, USER);
    return null;
  });
}

export async function clearListingBookingAction(listingId: string) {
  return runAction(async () => {
    await booking.clearListingBooking(listingId, USER);
    return null;
  });
}

// Trips of a move (« Trajets »): options compared, chosen, booked; discount cards.

export async function createTripAction(moveId: string, input: TripInput) {
  return runAction(async () => ({ id: (await trips.upsertTrip(moveId, input, USER)).trip.id }));
}

export async function updateTripAction(id: string, patch: TripPatch) {
  return runAction(async () => {
    await trips.updateTrip(id, patch, USER);
    return null;
  });
}

export async function deleteTripAction(id: string) {
  return runAction(async () => trips.deleteTrip(id, USER));
}

export async function moveTripAction(id: string, direction: -1 | 1) {
  return runAction(async () => trips.moveTrip(id, direction === -1 ? -1 : 1, USER));
}

export async function researchTripAction(id: string) {
  return runAction(async () => {
    const r = await trips.researchTrip(id, USER);
    return { added: r.added, updated: r.updated, kept: r.kept, cardsAdded: r.cardsAdded, caveats: r.caveats, timetables: r.timetables };
  });
}

/** The real departures of a day (one option or all) and the real lines on the map. */
export async function readTripTimetablesAction(tripId: string, input: TripTimetableInput) {
  return runAction(async () => {
    const r = await timetables.readTripTimetables(tripId, input, USER);
    return { enabled: r.enabled, stopped: r.stopped, date: r.date, results: r.results };
  });
}

export async function addTripOptionAction(tripId: string, input: TripOptionInput) {
  return runAction(async () => ({ id: (await trips.addTripOption(tripId, input, USER)).option.id }));
}

export async function updateTripOptionAction(tripId: string, optionId: string, patch: TripOptionPatch) {
  return runAction(async () => ({ status: (await trips.updateTripOption(tripId, optionId, patch, USER)).option.status }));
}

export async function removeTripOptionAction(tripId: string, optionId: string) {
  return runAction(async () => {
    await trips.removeTripOption(tripId, optionId, USER);
    return null;
  });
}

export async function saveTripCardAction(tripId: string, input: TravelCardInput) {
  return runAction(async () => {
    await trips.saveTripCard(tripId, input, USER);
    return null;
  });
}

export async function removeTripCardAction(tripId: string, cardId: string) {
  return runAction(async () => {
    await trips.removeTripCard(tripId, cardId, USER);
    return null;
  });
}

export async function addTemplateProceduresAction(moveId: string, templateKeys?: string[]) {
  return runAction(async () => proc.addProceduresFromTemplates(moveId, templateKeys ?? null, USER));
}

export async function researchProceduresAction(moveId: string) {
  return runAction(async () => proc.researchProcedures(moveId, USER));
}

export async function addProcedureAction(moveId: string, input: Record<string, unknown>) {
  return runAction(async () => proc.addProcedures(moveId, [input], USER, "USER"));
}

export async function updateProcedureAction(id: string, patch: Record<string, unknown>) {
  return runAction(async () => {
    await proc.updateProcedure(id, patch, USER);
    return null;
  });
}

export async function deleteProcedureAction(id: string) {
  return runAction(async () => proc.deleteProcedure(id, USER));
}

export async function addStepAction(procedureId: string, input: Record<string, unknown>) {
  return runAction(async () => {
    await proc.addStep(procedureId, input);
    return null;
  });
}

export async function updateStepAction(stepId: string, patch: Record<string, unknown>) {
  return runAction(async () => {
    await proc.updateStep(stepId, patch);
    return null;
  });
}

export async function deleteStepAction(stepId: string) {
  return runAction(async () => proc.deleteStep(stepId));
}

export async function moveStepAction(stepId: string, direction: -1 | 1) {
  return runAction(async () => proc.moveStep(stepId, direction === -1 ? -1 : 1));
}

/**
 * A file chosen on a step: added to the documents (name and kind guessed, the same file twice is found again), then
 * linked to the step, as a required document (`label`) or as a document received at this step.
 */
export async function attachStepFileAction(stepId: string, formData: FormData) {
  return runAction(async () => {
    const file = formData.get("file");
    const t = await serverT("server.errors");
    if (!file || typeof file === "string" || (file as File).size === 0) throw new AppError("VALIDATION", t("chooseFile"));
    const f = file as File;
    if (f.size > storageConfig.maxUploadBytes) throw new AppError("VALIDATION", t("fileTooLarge", { max: Math.round(storageConfig.maxUploadBytes / 1048576) }));
    const result = await docs.importDocumentFile({ buffer: Buffer.from(await f.arrayBuffer()), fileName: f.name }, USER);
    if (result.status === "unsupported" || result.status === "failed") throw new AppError("VALIDATION", result.reason);
    const label = String(formData.get("label") ?? "").trim();
    if (formData.get("role") === "required" && label) {
      const { step } = await proc.getStepContext(stepId);
      await proc.updateStep(stepId, { documentLinks: [...step.documentLinks.filter((l) => l.label !== label), { label, documentId: result.documentId }] });
    } else {
      await proc.addReceivedDocument(stepId, result.documentId);
    }
    return { documentId: result.documentId, name: result.name, duplicate: result.status === "duplicate" };
  });
}

// Inbox → procedure step (the review of an imported e-mail or document)

export async function inboxProcedureProposalAction(inboxId: string) {
  return runAction(() => procInbox.inboxProcedureProposal(inboxId), { revalidate: false });
}

export async function matchInboxProcedureAction(inboxId: string) {
  return runAction(() => procInbox.matchInboxWithAssistant(inboxId), { revalidate: false });
}

export async function applyInboxToStepAction(inboxId: string, input: procInbox.ApplyInboxStepInput) {
  return runAction(() => procInbox.applyInboxToStep(inboxId, input, USER));
}

export async function addPlaceAction(moveId: string, input: PlaceInput) {
  return runAction(() => mv.addPlace(moveId, input, USER));
}

export async function removePlaceAction(moveId: string, placeId: string) {
  return runAction(() => mv.removePlace(moveId, placeId, USER));
}

export async function listSharesAction(moveId: string) {
  return runAction(() => shares.listShares(moveId));
}

export async function createShareAction(moveId: string, input: ShareInput) {
  return runAction(() => shares.createShare(moveId, input, USER));
}

export async function revokeShareAction(id: string) {
  return runAction(async () => {
    await shares.revokeShare(id, USER);
    return null;
  });
}
