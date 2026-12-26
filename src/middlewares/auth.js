import jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma.js";

export async function requireAuth(req, res, next) {
  const token = req.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return res.status(401).json({ ok: false, error: "Autentikasi diperlukan." });

  let userId;
  try {
    const claims = jwt.verify(token, secret);
    userId = claims.userId;
    if (typeof userId !== "string") throw new Error("Invalid token subject");
  } catch {
    return res.status(401).json({ ok: false, error: "Token tidak valid atau kedaluwarsa." });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, businessProfile: { select: { id: true } } },
  });
  if (!user?.businessProfile) return res.status(401).json({ ok: false, error: "Akun tidak memiliki profil usaha." });
  req.user = { userId: user.id, businessId: user.businessProfile.id, email: user.email, role: user.role };
  return next();
}
