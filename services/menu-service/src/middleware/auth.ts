import type { NextFunction, Request, Response } from "express";
import { ProblemError } from "../errors/problemDetails";
import { verifyAccessToken } from "../security/jwt";
import type { AuthUser, UserRole } from "../types";

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export function createAuthMiddleware(jwtSecret: string) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const authHeader = req.header("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      next(
        new ProblemError(
          401,
          "unauthorized",
          "Unauthorized",
          "Token autentikasi Bearer wajib disertakan pada header Authorization."
        )
      );
      return;
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      next(
        new ProblemError(
          401,
          "unauthorized",
          "Unauthorized",
          "Token Bearer tidak boleh kosong."
        )
      );
      return;
    }

    try {
      req.user = verifyAccessToken(token, jwtSecret);
      next();
    } catch {
      next(
        new ProblemError(
          401,
          "unauthorized",
          "Unauthorized",
          "Token JWT tidak valid atau sudah kedaluwarsa."
        )
      );
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(
        new ProblemError(
          401,
          "unauthorized",
          "Unauthorized",
          "Pengguna belum terautentikasi."
        )
      );
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new ProblemError(
          403,
          "forbidden",
          "Forbidden",
          `Role '${req.user.role}' tidak memiliki izin untuk mengakses endpoint ini.`
        )
      );
      return;
    }

    next();
  };
}
