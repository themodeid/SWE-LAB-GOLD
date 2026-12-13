import { z } from "zod";

export const registerSchema = z.object({
  email: z.string().trim().email("Format email tidak valid").max(150),
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(100),
  password: z
    .string()
    .min(8, "Kata sandi minimal 8 karakter")
    .max(100, "Kata sandi maksimal 100 karakter"),
});

export const loginSchema = z.object({
  email: z.string().trim().email("Format email tidak valid").max(150),
  password: z.string().min(1, "Kata sandi wajib diisi").max(100),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
