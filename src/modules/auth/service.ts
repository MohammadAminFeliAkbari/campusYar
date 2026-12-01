import "server-only";

import { compare, hash } from "bcryptjs";
import { SignJWT } from "jose";
import { Prisma } from "@/generated/prisma/client";
import { ApiError } from "@/lib/server/api";
import { serverEnv } from "@/lib/server/env";
import * as users from "@/modules/users/repository";
import type { LoginInput, RegisterInput } from "./schemas";

const jwtKey = new TextEncoder().encode(serverEnv.JWT_SECRET);

async function issueToken(userId: string) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(jwtKey);
}

export async function register(input: RegisterInput) {
  const existing = await users.findUserByEmail(input.email);
  if (existing) throw new ApiError(409, "EMAIL_IN_USE", "An account with this email already exists");

  const passwordHash = await hash(input.password, 12);
  try {
    const user = await users.createReporter({ email: input.email, name: input.name, passwordHash });
    return {
      token: await issueToken(user.id),
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ApiError(409, "EMAIL_IN_USE", "An account with this email already exists");
    }
    throw error;
  }
}

export async function login(input: LoginInput) {
  const user = await users.findUserByEmail(input.email);
  if (!user || !(await compare(input.password, user.passwordHash))) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
  }

  return {
    token: await issueToken(user.id),
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
  };
}
