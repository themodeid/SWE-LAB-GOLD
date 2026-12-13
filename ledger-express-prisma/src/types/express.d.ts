export interface AuthUserPayload {
  userId: string;
  role: "USER" | "ADMIN";
  walletId: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
    }
  }
}

export {};
