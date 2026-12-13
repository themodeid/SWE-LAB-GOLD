import bcrypt from "bcryptjs";
import jwt, { SignOptions } from "jsonwebtoken";
import { ENV } from "../../config/env";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { LoginInput, RegisterInput } from "./auth.schema";

export interface AuthUserRecord {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: "USER" | "ADMIN";
  createdAt: Date;
  wallet: {
    id: string;
    balance: number;
  } | null;
}

export interface AuthDbClient {
  user: {
    findUnique(args: {
      where: { email?: string; id?: string };
      include?: { wallet: boolean };
    }): Promise<AuthUserRecord | null>;
  };
  $transaction<T>(
    fn: (tx: {
      user: {
        create(args: {
          data: {
            email: string;
            passwordHash: string;
            name: string;
            role: "USER";
            wallet: { create: { balance: number } };
          };
          include: { wallet: true };
        }): Promise<AuthUserRecord>;
      };
    }) => Promise<T>
  ): Promise<T>;
}

function signAuthToken(payload: {
  userId: string;
  role: "USER" | "ADMIN";
  walletId: string;
}): string {
  const options: SignOptions = {
    expiresIn: ENV.JWT_EXPIRES_IN as SignOptions["expiresIn"],
  };
  return jwt.sign(payload, ENV.JWT_SECRET, options);
}

function toSafeUser(user: AuthUserRecord) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    wallet: user.wallet
      ? { id: user.wallet.id, balance: user.wallet.balance }
      : null,
    createdAt: user.createdAt,
  };
}

/**
 * Create an AuthService backed by either Prisma or a mock DB client for unit tests.
 */
export function createAuthService(
  db: AuthDbClient = prisma as unknown as AuthDbClient
) {
  return {
    async register(input: RegisterInput) {
      const normalizedEmail = input.email.toLowerCase();
      const existing = await db.user.findUnique({
        where: { email: normalizedEmail },
      });

      if (existing) {
        throw new AppError("Email sudah terdaftar", 409, "EMAIL_ALREADY_EXISTS");
      }

      const passwordHash = await bcrypt.hash(input.password, 10);

      const created = await db.$transaction(async (tx) => {
        return tx.user.create({
          data: {
            email: normalizedEmail,
            passwordHash,
            name: input.name,
            // Force USER role server-side to prevent privilege escalation on public register.
            role: "USER",
            wallet: {
              create: { balance: 0 },
            },
          },
          include: { wallet: true },
        });
      });

      if (!created.wallet) {
        throw new AppError("Gagal membuat dompet pengguna", 500, "WALLET_CREATE_FAILED");
      }

      const token = signAuthToken({
        userId: created.id,
        role: created.role,
        walletId: created.wallet.id,
      });

      return {
        user: toSafeUser(created),
        token,
      };
    },

    async login(input: LoginInput) {
      const normalizedEmail = input.email.toLowerCase();
      const user = await db.user.findUnique({
        where: { email: normalizedEmail },
        include: { wallet: true },
      });

      if (!user || !user.wallet) {
        throw new AppError(
          "Email atau kata sandi salah",
          401,
          "INVALID_CREDENTIALS"
        );
      }

      const validPassword = await bcrypt.compare(input.password, user.passwordHash);
      if (!validPassword) {
        throw new AppError(
          "Email atau kata sandi salah",
          401,
          "INVALID_CREDENTIALS"
        );
      }

      const token = signAuthToken({
        userId: user.id,
        role: user.role,
        walletId: user.wallet.id,
      });

      return {
        user: toSafeUser(user),
        token,
      };
    },

    async getMe(userId: string) {
      const user = await db.user.findUnique({
        where: { id: userId },
        include: { wallet: true },
      });

      if (!user) {
        throw new AppError("Pengguna tidak ditemukan", 404, "USER_NOT_FOUND");
      }

      return toSafeUser(user);
    },
  };
}

export const authService = createAuthService();
