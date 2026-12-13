import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { ENV } from "../config/env";
import { AuthUserPayload } from "../types/express";
import { AppError } from "../utils/appError";

export function authGuard(req: Request, _res: Response, next: NextFunction): void {
  const cookieToken = req.cookies?.ledger_token as string | undefined;
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : undefined;

  const token = cookieToken || bearerToken;
  if (!token) {
    next(new AppError("Autentikasi diperlukan (silakan login)", 401, "UNAUTHORIZED"));
    return;
  }

  try {
    const decoded = jwt.verify(token, ENV.JWT_SECRET) as AuthUserPayload;
    if (!decoded?.userId || !decoded?.role || !decoded?.walletId) {
      next(new AppError("Payload token tidak valid", 401, "INVALID_TOKEN"));
      return;
    }
    req.user = {
      userId: decoded.userId,
      role: decoded.role,
      walletId: decoded.walletId,
    };
    next();
  } catch (err) {
    next(err);
  }
}
