import React from "react";
import { useAuth, type UserRole } from "@/contexts/AuthContext";

interface Props {
  allow: UserRole[];
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

export function RoleGuard({ allow, children, fallback = null }: Props) {
  const { role } = useAuth();
  if (!allow.includes(role)) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
