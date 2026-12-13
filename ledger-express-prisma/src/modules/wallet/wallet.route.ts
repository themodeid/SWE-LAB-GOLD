import { Router } from "express";
import { authGuard } from "../../middlewares/authGuard";
import { requireRole } from "../../middlewares/roleGuard";
import {
  getMutationsController,
  topupController,
  transferController,
} from "./wallet.controller";

const router = Router();

router.post("/topup", authGuard, requireRole("ADMIN"), topupController);
router.post("/transfer", authGuard, transferController);
router.get("/:id/mutations", authGuard, getMutationsController);

export default router;
