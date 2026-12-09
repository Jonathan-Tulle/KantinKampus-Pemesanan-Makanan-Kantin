import jwt, { type JwtPayload } from "jsonwebtoken";
import type { AuthUser, UserRole } from "../types";

function isValidRole(value: unknown): value is UserRole {
  return value === "user" || value === "admin";
}

/**
 * Menandatangani JWT HS256 dengan klaim minimal sub dan role.
 */
export function signAccessToken(
  user: AuthUser,
  jwtSecret: string,
  expiresInSeconds: number
): string {
  return jwt.sign({ sub: user.sub, role: user.role }, jwtSecret, {
    algorithm: "HS256",
    expiresIn: expiresInSeconds,
  });
}

/**
 * Memverifikasi token JWT HS256 dan mengembalikan klaim AuthUser yang tervalidasi.
 */
export function verifyAccessToken(token: string, jwtSecret: string): AuthUser {
  const decoded = jwt.verify(token, jwtSecret, {
    algorithms: ["HS256"],
  }) as JwtPayload;

  if (typeof decoded.sub !== "string" || !decoded.sub || !isValidRole(decoded.role)) {
    throw new Error("Klaim token JWT tidak valid (membutuhkan sub dan role).");
  }

  return {
    sub: decoded.sub,
    role: decoded.role,
  };
}
