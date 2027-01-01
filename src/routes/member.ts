import { Router } from "express";
import {
  getMemberHousehold,
  patchHouseholdAddress,
  patchHouseholdMember,
  refuseGuestPassPurchase
} from "../handlers/member";
import { memberAuth } from "../middleware/memberAuth";

/** For families, who open these with their private link. No staff session works here, and none is given. */
export const memberRouter = Router();

memberRouter.use(memberAuth);
memberRouter.get("/", getMemberHousehold);
memberRouter.patch("/household/members/:id", patchHouseholdMember);
memberRouter.patch("/household/address", patchHouseholdAddress);
memberRouter.post("/guest-pass", refuseGuestPassPurchase);
