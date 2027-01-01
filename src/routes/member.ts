import { Router } from "express";
import {
  getMemberHousehold,
  patchHouseholdAddress,
  patchHouseholdMember,
  recoverLink,
  refuseGuestPassPurchase
} from "../handlers/member";
import { memberAuth } from "../middleware/memberAuth";

/** For families, who open these with their private link. No staff session works here, and none is given. */
export const memberRouter = Router();

// Before the link check, because whoever asks for a link has none.
memberRouter.post("/recover", recoverLink);
memberRouter.use(memberAuth);
memberRouter.get("/", getMemberHousehold);
memberRouter.patch("/household/members/:id", patchHouseholdMember);
memberRouter.patch("/household/address", patchHouseholdAddress);
memberRouter.post("/guest-pass", refuseGuestPassPurchase);
