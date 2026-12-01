"use client";

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "./client";

type AuthState = { loading: boolean; user: User | null };

export function useAuthUser(): AuthState {
  const [state, setState] = useState<AuthState>({ loading: true, user: null });

  useEffect(() => {
    let active = true;
    const client = createClient();
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      if (active) setState({ loading: false, user: session?.user?.is_anonymous ? null : session?.user ?? null });
    });

    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  return state;
}
