export type UserRole = "user" | "admin";

export interface AuthUser {
  sub: string;
  role: UserRole;
}

export interface MenuItem {
  id: number;
  name: string;
  price: number;
  available: boolean;
}

export interface UserRecord {
  id: number;
  username: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
}

export interface SeedAccountInput {
  username: string;
  password: string;
  role: UserRole;
}

export interface LoginResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  user: {
    username: string;
    role: UserRole;
  };
}
