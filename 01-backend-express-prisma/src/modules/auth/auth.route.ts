import { Router } from "express";
import { authGuard } from "../../middlewares/authGuard";
import {
  loginController,
  logoutController,
  meController,
  registerController,
} from "./auth.controller";

const router = Router();

router.post("/register", registerController);
router.post("/login", loginController);
router.post("/logout", logoutController);
router.get("/me", authGuard, meController);

export default router;
