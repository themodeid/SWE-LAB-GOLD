import { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/appError";

export function requireRole(...roles: Array<"USER" | "ADMIN">) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError("Autentikasi diperlukan", 401, "UNAUTHORIZED"));
      return;
    }

    if (!roles.includes(req.user.role)) {
      next(
        new AppError(
          "Anda tidak memiliki izin untuk aksi ini",
          403,
          "FORBIDDEN_ROLE"
        )
      );
      return;
    }

    next();
  };
}
