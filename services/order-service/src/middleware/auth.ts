import type { NextFunction, Request, Response } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { ProblemError } from "../errors/problemDetails";
import type { AuthUser, UserRole } from "../types";

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

function isValidRole(value: unknown): value is UserRole {
  return value === "user" || value === "admin";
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
      const decoded = jwt.verify(token, jwtSecret, {
        algorithms: ["HS256"],
      }) as JwtPayload;

      if (typeof decoded.sub !== "string" || !decoded.sub || !isValidRole(decoded.role)) {
        next(
          new ProblemError(
            401,
            "unauthorized",
            "Unauthorized",
            "Klaim token JWT tidak valid (membutuhkan sub dan role)."
          )
        );
        return;
      }

      req.user = {
        sub: decoded.sub,
        role: decoded.role,
      };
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
