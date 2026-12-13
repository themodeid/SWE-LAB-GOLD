import { NextFunction, Request, Response } from "express";
import { ENV } from "../../config/env";
import { AppError } from "../../utils/appError";
import { loginSchema, registerSchema } from "./auth.schema";
import { authService } from "./auth.service";

const COOKIE_NAME = "ledger_token";

function setAuthCookie(res: Response, token: string): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: ENV.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000,
  });
}

export async function registerController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const payload = registerSchema.parse(req.body);
    const result = await authService.register(payload);
    setAuthCookie(res, result.token);
    res.status(201).json({
      status: "success",
      data: result.user,
    });
  } catch (err) {
    next(err);
  }
}

export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const payload = loginSchema.parse(req.body);
    const result = await authService.login(payload);
    setAuthCookie(res, result.token);
    res.status(200).json({
      status: "success",
      data: result.user,
    });
  } catch (err) {
    next(err);
  }
}

export function logoutController(_req: Request, res: Response): void {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: ENV.NODE_ENV === "production",
    sameSite: "lax",
  });
  res.status(200).json({
    status: "success",
    message: "Logout berhasil",
  });
}

export async function meController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Autentikasi diperlukan", 401, "UNAUTHORIZED");
    }
    const profile = await authService.getMe(req.user.userId);
    res.status(200).json({
      status: "success",
      data: profile,
    });
  } catch (err) {
    next(err);
  }
}
