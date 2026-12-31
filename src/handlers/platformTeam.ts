import type { RequestHandler } from "express";
import { z } from "zod";
import { sendTeamInvite } from "../lib/adminInvite";
import type { StaffResponse } from "../middleware/jwtAuth";
import { inviteTeamMember, listTeam, removeTeamMember, resendTeamInvite, type TeamInvite } from "../services/platformTeam";
import { nameSchema } from "./platform";

const inviteSchema = z.object({
  name: nameSchema("Name"),
  email: z.string().trim().toLowerCase().email("Enter a valid email address")
});
const memberParamsSchema = z.object({ staffId: z.string().min(1) });

const send = async ({ member, inviterName }: TeamInvite) => ({
  member,
  inviteSent: await sendTeamInvite({ staffId: member.id, name: member.name, email: member.email, inviterName })
});

export const getTeam: RequestHandler = async (_req, res, next) => {
  try {
    res.json({ status: "ok", data: { team: await listTeam() } });
  } catch (error) {
    next(error);
  }
};

export const inviteToTeam: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const invite = await inviteTeamMember(actorStaffId, inviteSchema.parse(req.body));
    res.status(201).json({ status: "ok", data: await send(invite) });
  } catch (error) {
    next(error);
  }
};

export const resendInviteToTeam: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { staffId } = memberParamsSchema.parse(req.params);
    res.json({ status: "ok", data: await send(await resendTeamInvite(actorStaffId, staffId)) });
  } catch (error) {
    next(error);
  }
};

export const removeFromTeam: RequestHandler = async (req, res, next) => {
  try {
    const actorStaffId = (res as StaffResponse).locals.staff.id;
    const { staffId } = memberParamsSchema.parse(req.params);
    await removeTeamMember(actorStaffId, staffId);
    res.json({ status: "ok", data: { removed: true } });
  } catch (error) {
    next(error);
  }
};
