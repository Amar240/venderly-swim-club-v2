import { Router } from "express";
import { receiveRegistration } from "../handlers/registrationWebhook";

/** Uses each club's own secret. Mount it before webhooksRouter, which asks for the global one on every path. */
export const registrationWebhookRouter = Router();

registrationWebhookRouter.post("/ghl/registration", receiveRegistration);
