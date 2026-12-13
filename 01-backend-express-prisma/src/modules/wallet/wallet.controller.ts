import { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/appError";
import {
  mutationsQuerySchema,
  topupSchema,
  transferSchema,
  walletIdParamSchema,
} from "./wallet.schema";
import { walletService } from "./wallet.service";

export async function topupController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const payload = topupSchema.parse(req.body);
    const result = await walletService.topup(payload);
    res.status(result.replayed ? 200 : 201).json({
      status: "success",
      replayed: result.replayed,
      data: result.transaction,
    });
  } catch (err) {
    next(err);
  }
}

export async function transferController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const payload = transferSchema.parse(req.body);

    // Anti-IDOR: non-admin users may only transfer from their own wallet.
    if (
      req.user &&
      req.user.role !== "ADMIN" &&
      payload.fromWalletId !== req.user.walletId
    ) {
      throw new AppError(
        "Tidak boleh mentransfer dari dompet milik orang lain",
        403,
        "FORBIDDEN_WALLET_ACCESS"
      );
    }

    const result = await walletService.transfer(payload);
    res.status(result.replayed ? 200 : 201).json({
      status: "success",
      replayed: result.replayed,
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMutationsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { id } = walletIdParamSchema.parse(req.params);

    // Anti-IDOR: non-admin users may only inspect their own wallet mutations.
    if (req.user && req.user.role !== "ADMIN" && id !== req.user.walletId) {
      throw new AppError(
        "Tidak boleh melihat mutasi dompet milik orang lain",
        403,
        "FORBIDDEN_WALLET_ACCESS"
      );
    }

    const query = mutationsQuerySchema.parse(req.query);
    const result = await walletService.getMutations(id, query);
    res.status(200).json({
      status: "success",
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
