import { Router, type NextFunction, type Request, type Response } from "express";
import type { MenuRepository } from "../db/menuRepository";
import { ProblemError } from "../errors/problemDetails";
import { logger } from "../observability/logger";
import { signAccessToken } from "../security/jwt";
import { verifyPassword } from "../security/password";
import type { LoginResponse } from "../types";

export interface AuthRouterDeps {
  repository: MenuRepository;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();

  router.post("/login", (req: Request, res: Response, next: NextFunction): void => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      next(
        new ProblemError(
          400,
          "validation-error",
          "Validation Error",
          "Body permintaan wajib berupa objek JSON."
        )
      );
      return;
    }

    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!username || !password) {
      next(
        new ProblemError(
          400,
          "validation-error",
          "Validation Error",
          "Field 'username' dan 'password' wajib diisi dan berupa string."
        )
      );
      return;
    }

    const user = deps.repository.findUserByUsername(username);
    if (!user || !verifyPassword(password, user.password_hash)) {
      const correlationId = String(res.locals.correlationId || "none");
      logger.warn("Login rejected due to invalid credentials", correlationId, {
        username,
      });
      next(
        new ProblemError(
          401,
          "unauthorized",
          "Unauthorized",
          "Username atau password tidak valid."
        )
      );
      return;
    }

    const accessToken = signAccessToken(
      { sub: user.username, role: user.role },
      deps.jwtSecret,
      deps.jwtExpiresInSeconds
    );

    const correlationId = String(res.locals.correlationId || "none");
    logger.info("User logged in", correlationId, {
      username: user.username,
      role: user.role,
    });

    const response: LoginResponse = {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: deps.jwtExpiresInSeconds,
      user: {
        username: user.username,
        role: user.role,
      },
    };

    res.status(200).json(response);
  });

  return router;
}
