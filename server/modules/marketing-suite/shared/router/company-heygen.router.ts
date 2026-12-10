/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { companyHeyGenController } from "../controller/company-heygen.controller";

export const companyHeyGenRouter = Router();

companyHeyGenRouter.get("/", requireAuth as any, companyHeyGenController.get as any);
