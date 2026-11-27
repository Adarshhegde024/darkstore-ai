import React, { createContext, useContext, useEffect, useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User } from "@supabase/supabase-js";

export type UserRole = "admin" | "manager" | "picker";

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  assigned_store_id: string | null;
}

const DEMO_PROFILES: Record<UserRole, UserProfile> = {
  admin: {
    id: "00000000-0000-0000-0000-000000000001",
    email: "admin@darkstore.ai",
    full_name: "Alex Admin",
    role: "admin",
    assigned_store_id: null,
  },
  manager: {
    id: "00000000-0000-0000-0000-000000000002",
    email: "manager@darkstore.ai",
    full_name: "Mira Manager",
    role: "manager",
    assigned_store_id: null, // Scoped to selected store or primary store
  },
  picker: {
    id: "00000000-0000-0000-0000-000000000003",
    email: "picker@darkstore.ai",
    full_name: "Pawan Picker",
    role: "picker",
    assigned_store_id: null,
  },
};

interface AuthContextValue {
  user: User | null;
  profile: UserProfile;
  role: UserRole;
  isLoading: boolean;
  isAdmin: boolean;
  isManager: boolean;
  isPicker: boolean;
  canManageStore: (storeId?: string | null) => boolean;
  canManageNetwork: boolean;
  canCreatePO: boolean;
  canConfigureChannels: boolean;
  canPackOrders: boolean;
  canAdjustStock: boolean;
  canAddStore: boolean;
  setDemoRole: (role: UserRole, storeId?: string | null) => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string, role?: UserRole) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [demoRole, setDemoRoleState] = useState<UserRole>(() => {
    const saved = localStorage.getItem("darkstore_demo_role");
    return saved === "manager" || saved === "picker" || saved === "admin" ? saved : "admin";
  });
  const [assignedStoreId, setAssignedStoreId] = useState<string | null>(() => {
    return localStorage.getItem("darkstore_assigned_store_id");
  });

  const [dbProfile, setDbProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        setUser(session?.user ?? null);
      })
      .catch(() => {
        /* Supabase offline / local mode */
      });

    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const res = supabase.auth.onAuthStateChange((_event, session) => {
        setUser(session?.user ?? null);
      });
      subscription = res.data.subscription;
    } catch {
      /* offline */
    }

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  // Fetch user profile when user logs in with Supabase Auth
  useEffect(() => {
    if (!user) {
      setDbProfile(null);
      return;
    }

    const fetchProfile = async () => {
      try {
        const { data, error } = await supabase
          .from("user_profiles" as never)
          .select("*")
          .eq("id", user.id)
          .maybeSingle();

        if (data && !error) {
          setDbProfile(data as unknown as UserProfile);
        }
      } catch {
        // Fall back to demo profile
      }
    };

    fetchProfile();
  }, [user]);

  const profile = useMemo(() => {
    if (dbProfile) return dbProfile;
    const base = DEMO_PROFILES[demoRole];
    return {
      ...base,
      assigned_store_id: assignedStoreId ?? base.assigned_store_id,
    };
  }, [dbProfile, demoRole, assignedStoreId]);

  const role = profile.role;
  const isAdmin = role === "admin";
  const isManager = role === "manager";
  const isPicker = role === "picker";

  const setDemoRole = (newRole: UserRole, storeId?: string | null) => {
    setDemoRoleState(newRole);
    localStorage.setItem("darkstore_demo_role", newRole);
    if (storeId !== undefined) {
      setAssignedStoreId(storeId);
      if (storeId) localStorage.setItem("darkstore_assigned_store_id", storeId);
      else localStorage.removeItem("darkstore_assigned_store_id");
    }
  };

  const canManageStore = (storeId?: string | null) => {
    if (isAdmin) return true;
    if (isManager) {
      if (!profile.assigned_store_id || !storeId) return true;
      return profile.assigned_store_id === storeId;
    }
    return false;
  };

  const canManageNetwork = isAdmin;
  const canCreatePO = isAdmin || isManager;
  const canConfigureChannels = isAdmin || isManager;
  const canPackOrders = true; // All roles can pack orders
  const canAdjustStock = true; // Pickers can perform cycle count adjustments
  const canAddStore = isAdmin;

  const signIn = async (email: string, password: string) => {
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const signUp = async (email: string, password: string, fullName: string, rolePreference: UserRole = "picker") => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName, role: rolePreference } },
      });
      if (error) throw error;
      if (data.user) {
        await supabase.from("user_profiles" as never).insert({
          id: data.user.id,
          email,
          full_name: fullName,
          role: rolePreference,
        } as never);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setDbProfile(null);
  };

  const value = {
    user,
    profile,
    role,
    isLoading,
    isAdmin,
    isManager,
    isPicker,
    canManageStore,
    canManageNetwork,
    canCreatePO,
    canConfigureChannels,
    canPackOrders,
    canAdjustStock,
    canAddStore,
    setDemoRole,
    signIn,
    signUp,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}
