import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { httpError } from "../middlewares/error.js";
import { requireAuth } from "../middlewares/auth.js";

const router = Router();

// A Google sign-up has no business data yet, so its profile starts with these
// placeholders until the user fills them in via PUT /profile/setup.
export const PLACEHOLDER_BUSINESS_NAME = "Usaha Saya";
export const PLACEHOLDER_CATEGORY = "Belum dipilih";

const credentialsSchema = z.object({ email: z.string().email().transform((value) => value.toLowerCase()), password: z.string().min(8).max(200) });
const profileSchema = z.object({
  businessName: z.string().trim().min(1).max(120),
  category: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((value) => value !== PLACEHOLDER_CATEGORY, "Pilih kategori usaha terlebih dahulu."),
  avatarUrl: z.string().url().nullable().optional(),
  isPublic: z.boolean().optional(),
});

/** True once the profile no longer carries the Google sign-up placeholder. */
export function isProfileComplete(profile) {
  return Boolean(profile?.businessName?.trim() && profile?.category?.trim() && profile.category !== PLACEHOLDER_CATEGORY);
}

/** Public shape of a user in every auth response (never includes passwordHash). */
export function serializeAuthUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    businessProfile: user.businessProfile,
    profileComplete: isProfileComplete(user.businessProfile),
  };
}

function tokenFor(user) {
  if (!process.env.JWT_SECRET) throw httpError(500, "JWT_SECRET belum dikonfigurasi.");
  return jwt.sign({ userId: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "7d" });
}

router.post("/register", async (req, res) => {
  const parsed = credentialsSchema.extend({ businessName: z.string().trim().min(1).max(120), category: z.string().trim().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  if (!process.env.JWT_SECRET) throw httpError(500, "JWT_SECRET belum dikonfigurasi.");
  const { email, password, businessName, category } = parsed.data;
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const user = await prisma.user.create({ data: { email, passwordHash, businessProfile: { create: { businessName, category } } }, include: { businessProfile: true } });
    return res.status(201).json({ ok: true, token: tokenFor(user), user: serializeAuthUser(user) });
  } catch (error) {
    if (error?.code === "P2002") throw httpError(409, "Email sudah terdaftar.");
    throw error;
  }
});

router.post("/login", async (req, res) => {
  const parsed = credentialsSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  if (!process.env.JWT_SECRET) throw httpError(500, "JWT_SECRET belum dikonfigurasi.");
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email }, include: { businessProfile: true } });
  if (!user?.passwordHash || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) throw httpError(401, "Email atau password salah.");
  return res.json({ ok: true, token: tokenFor(user), user: serializeAuthUser(user) });
});

router.post("/google", async (req, res) => {
  const parsed = z.object({ credential: z.string().min(1).max(8192) }).safeParse(req.body);
  if (!parsed.success) throw httpError(400, "Google credential tidak valid.");
  if (!process.env.JWT_SECRET) throw httpError(500, "JWT_SECRET belum dikonfigurasi.");
  if (!process.env.GOOGLE_CLIENT_ID) throw httpError(500, "GOOGLE_CLIENT_ID belum dikonfigurasi.");

  let googleIdentity;
  try {
    const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(parsed.data.credential)}`, {
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw httpError(401, "Google credential tidak valid atau kedaluwarsa.");
    googleIdentity = await response.json();
  } catch (error) {
    if (error.status) throw error;
    throw httpError(502, "Tidak dapat memverifikasi Google credential.");
  }

  const issuerIsGoogle = ["accounts.google.com", "https://accounts.google.com"].includes(googleIdentity.iss);
  if (
    googleIdentity.aud !== process.env.GOOGLE_CLIENT_ID ||
    !issuerIsGoogle ||
    googleIdentity.email_verified !== "true" ||
    !googleIdentity.sub ||
    !googleIdentity.email
  ) {
    throw httpError(401, "Identitas Google belum terverifikasi untuk aplikasi ini.");
  }

  const email = googleIdentity.email.toLowerCase();
  try {
    const account = await prisma.oauthAccount.findUnique({
      where: { provider_providerAccountId: { provider: "google", providerAccountId: googleIdentity.sub } },
      include: { user: { include: { businessProfile: true } } },
    });
    let user = account?.user;

    if (!user) {
      const existingUser = await prisma.user.findUnique({ where: { email }, include: { businessProfile: true } });
      user = await prisma.$transaction(async (tx) => {
        const linkedUser = existingUser
          ? await tx.user.update({
              where: { id: existingUser.id },
              data: {
                oauthAccounts: { create: { provider: "google", providerAccountId: googleIdentity.sub } },
                ...(existingUser.businessProfile ? {} : {
                  businessProfile: {
                    create: {
                      businessName: PLACEHOLDER_BUSINESS_NAME,
                      category: PLACEHOLDER_CATEGORY,
                      avatarUrl: googleIdentity.picture || null,
                    },
                  },
                }),
              },
              include: { businessProfile: true },
            })
          : await tx.user.create({
              data: {
                email,
                oauthAccounts: { create: { provider: "google", providerAccountId: googleIdentity.sub } },
                businessProfile: {
                  create: {
                    businessName: PLACEHOLDER_BUSINESS_NAME,
                    category: PLACEHOLDER_CATEGORY,
                    avatarUrl: googleIdentity.picture || null,
                  },
                },
              },
              include: { businessProfile: true },
            });
        return linkedUser;
      });
    }

    return res.json({
      ok: true,
      token: tokenFor(user),
      user: serializeAuthUser(user),
    });
  } catch (error) {
    if (error?.code === "P2002") throw httpError(409, "Akun Google ini sudah tertaut ke akun lain. Coba login ulang.");
    throw error;
  }
});

// Current user + business profile, read fresh from the database. The frontend
// uses it to verify profile completion instead of trusting its own session.
router.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.userId },
    select: {
      id: true,
      email: true,
      role: true,
      createdAt: true,
      passwordHash: true,
      businessProfile: { select: { id: true, businessName: true, category: true, avatarUrl: true, isPublic: true } },
      oauthAccounts: { select: { provider: true } },
    },
  });
  if (!user?.businessProfile) throw httpError(401, "Akun tidak memiliki profil usaha.");

  const { passwordHash, oauthAccounts, createdAt, ...rest } = user;
  const providers = [...new Set([...(passwordHash ? ["password"] : []), ...oauthAccounts.map((account) => account.provider)])];
  res.set("Cache-Control", "no-store");
  return res.json({ ok: true, user: { ...serializeAuthUser(rest), createdAt, providers } });
});

router.put("/profile/setup", requireAuth, async (req, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  const profile = await prisma.businessProfile.update({ where: { id: req.user.businessId }, data: parsed.data });
  return res.json({ ok: true, profile, profileComplete: isProfileComplete(profile) });
});

export default router;
